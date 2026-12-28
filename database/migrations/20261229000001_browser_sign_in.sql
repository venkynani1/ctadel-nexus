-- The slow part of a password check (scrypt) now runs on the person's own device. The device sends
-- the 32 bytes scrypt gives, and the database compares their SHA-256 with `verifier`. A copy of the
-- verifier is as slow to attack as before: every guess still costs one full scrypt.
--
-- Nothing here changes an existing password, and the earlier version of the app keeps working.

alter table nexus.passwords
  add column kdf text,
  add column verifier bytea check (length(verifier) = 32);

create function nexus.from_base64url(p text) returns bytea
language sql immutable strict as $$
  select decode(rpad(translate(p, '-_', '+/'), (length(p) + 3) / 4 * 4, '='), 'base64')
$$;

-- When this is on, the scrypt result itself is no longer kept. See seal_passwords().
create table nexus.security_state (
  only_row boolean primary key default true check (only_row),
  passwords_sealed boolean not null default false
);
insert into nexus.security_state default values;
alter table nexus.security_state enable row level security;

-- Every way of saving a password passes here, so weaker settings are refused wherever they come from.
create function nexus.read_password_hash() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare p text[] := string_to_array(new.hash, '$');
begin
  if array_length(p, 1) <> 6 or p[1] <> 'scrypt' or p[2]::int < 32768 or p[3]::int < 8
     or p[4]::int < 3 or p[2]::int > 1048576 or p[3]::int > 32 or p[4]::int > 16
     or length(from_base64url(p[5])) < 16 or length(from_base64url(p[6])) <> 32 then
    raise exception 'The password could not be saved' using errcode = 'P0001';
  end if;
  new.kdf := array_to_string(p[1:5], '$');
  new.verifier := sha256(from_base64url(p[6]));
  if (select passwords_sealed from security_state) then
    new.hash := new.kdf || '$' || repeat('A', 43);
  end if;
  return new;
end $$;
create trigger passwords_read before insert or update of hash on nexus.passwords
  for each row execute function nexus.read_password_hash();
update nexus.passwords set hash = hash;
alter table nexus.passwords alter column kdf set not null, alter column verifier set not null;

-- Run once, when the earlier version is no longer used. Until then `hash` still holds the scrypt
-- result it needs. Afterwards nothing in the database can be sent to sign in, and the earlier
-- version refuses every password.
create function nexus.seal_passwords() returns int
language plpgsql set search_path = nexus, pg_temp as $$
declare n int;
begin
  update security_state set passwords_sealed = true;
  alter table passwords disable trigger passwords_read;
  update passwords set hash = kdf || '$' || repeat('A', 43);
  get diagnostics n = row_count;
  alter table passwords enable trigger passwords_read;
  return n;
end $$;

-- Requests -------------------------------------------------------------------

-- First statement of every request: finds the person behind the session, checks the permission and
-- sets up row-level security for the rest of the transaction. A refusal ends the transaction, so
-- nothing after it runs. With p_system the rest runs as the server itself.
create function nexus.enter(p_token bytea, p_need text[], p_system boolean, p_temporary boolean)
returns json
language plpgsql as $$
declare v record; v_user json;
begin
  select s.user_id, p.email, p.full_name, p.role_key, r.name as role_name, p.must_change_password,
         s.last_seen_at < now() - interval '1 hour' as stale
    into v
    from nexus.sessions s join nexus.profiles p on p.id = s.user_id join nexus.roles r on r.key = p.role_key
   where s.token_hash = p_token and p.is_active
     and s.created_at > now() - interval '30 days' and s.last_seen_at > now() - interval '7 days';
  if not found then raise exception 'Sign in first' using errcode = 'NX401'; end if;
  if v.must_change_password and not p_temporary then
    raise exception 'Change the temporary password first' using errcode = 'NX428';
  end if;
  if v.stale then update nexus.sessions set last_seen_at = now() where token_hash = p_token; end if;
  perform set_config('nexus.user_id', v.user_id::text, true), set_config('search_path', 'nexus', true);
  -- p_need holds "area.action" entries. Any one of them is enough.
  if p_need is not null and not exists (select 1 from unnest(p_need) n
       where nexus.has_permission(split_part(n, '.', 1), split_part(n, '.', 2))) then
    raise exception 'No access' using errcode = 'NX403';
  end if;
  v_user := json_build_object('id', v.user_id, 'email', v.email, 'fullName', v.full_name,
    'roleKey', v.role_key, 'roleName', v.role_name, 'mustChangePassword', v.must_change_password,
    'permissions', (select coalesce(json_agg(module || '.' || action), '[]')
                    from nexus.permissions where nexus.has_permission(module, action)));
  if not p_system then perform set_config('role', 'nexus_app', true); end if;
  return v_user;
end $$;

-- Signing in -----------------------------------------------------------------

-- The settings the device needs before it can work on a password. Null when there is no account:
-- the server then answers with made-up settings, so nobody learns which emails exist.
create function nexus.sign_in_settings(p_email text, p_ip text) returns json
language plpgsql set search_path = nexus, pg_temp as $$
begin
  if not hit_rate_limit('settings:' || p_ip, 100, '15 minutes') then
    return json_build_object('error', 'Too many attempts. Wait 15 minutes and try again.');
  end if;
  return json_build_object('kdf', (select w.kdf from profiles p join passwords w on w.user_id = p.id
                                   where lower(p.email) = lower(p_email) and p.is_active));
end $$;

create function nexus.sign_in(p_email text, p_ip text, p_key bytea, p_token bytea, p_old bytea)
returns json language plpgsql set search_path = nexus, pg_temp as $$
declare v record;
begin
  -- Both counters count, as before: one for the address and one for this account from there.
  if not (select a and b from (select
        hit_rate_limit('login:' || p_ip, 50, '15 minutes') as a,
        hit_rate_limit('login:' || p_ip || ':' || lower(p_email), 8, '15 minutes') as b) x) then
    return json_build_object('error', 'Too many attempts. Wait 15 minutes and try again.');
  end if;
  select p.id, p.must_change_password into v from profiles p join passwords w on w.user_id = p.id
   where lower(p.email) = lower(p_email) and p.is_active and w.verifier = sha256(p_key);
  if not found then
    perform write_audit('login_failed', 'session', null, jsonb_build_object('email', lower(p_email)));
    return json_build_object('error', 'The email or password is not correct, or the account is inactive.');
  end if;
  delete from sessions s where token_hash = p_old or created_at <= now() - interval '30 days'
                            or last_seen_at <= now() - interval '7 days';
  insert into sessions (token_hash, user_id) values (p_token, v.id);
  perform set_config('nexus.user_id', v.id::text, true);
  perform write_audit('login', 'session', v.id::text, '{}');
  return json_build_object('redirect',
    case when v.must_change_password then '/change-password' else '/dashboard' end);
end $$;

-- The settings behind one's own password, for changing it.
create function nexus.own_password_settings() returns text
language sql stable security definer set search_path = nexus, pg_temp as $$
  select kdf from passwords where user_id = current_user_id()
$$;

create function nexus.change_password(p_key bytea, p_hash text, p_token bytea) returns json
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_user uuid := current_user_id(); v_first boolean;
begin
  if not hit_rate_limit('password:' || v_user, 8, '15 minutes') then
    return json_build_object('error', 'Too many attempts. Wait 15 minutes and try again.');
  end if;
  if not exists (select 1 from passwords where user_id = v_user and verifier = sha256(p_key)) then
    return json_build_object('error', 'The current password is not correct.');
  end if;
  select must_change_password into v_first from profiles where id = v_user;
  perform set_password(v_user, p_hash); -- Also signs out every device.
  perform write_audit('password_changed', 'session', v_user::text, '{}');
  insert into sessions (token_hash, user_id) values (p_token, v_user);
  return case when v_first then json_build_object('redirect', '/dashboard')
    else json_build_object('success', 'Password changed. Other devices have been signed out.') end;
end $$;

-- Signed-in devices ----------------------------------------------------------

create function nexus.user_sessions(p_user uuid)
returns table (started_at timestamptz, last_seen_at timestamptz)
language sql stable security definer set search_path = nexus, pg_temp as $$
  select created_at, last_seen_at from sessions
  where user_id = p_user and has_permission('administration', 'view')
    and created_at > now() - interval '30 days' and last_seen_at > now() - interval '7 days'
  order by last_seen_at desc
$$;

create function nexus.revoke_sessions(p_user uuid) returns int
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare n int;
begin
  if not has_permission('administration', 'edit') or (not is_super_admin()
      and exists (select 1 from profiles where id = p_user and role_key = 'super_admin')) then
    raise exception 'You do not have permission to sign this person out' using errcode = '42501';
  end if;
  delete from sessions where user_id = p_user;
  get diagnostics n = row_count;
  perform write_audit('sessions_revoked', 'profiles', p_user::text, jsonb_build_object('devices', n));
  return n;
end $$;

-- A password for someone else. Null when only a Super Admin may do it.
create function nexus.reset_user_password(p_user uuid, p_hash text) returns text
language plpgsql set search_path = nexus, pg_temp as $$
declare v_name text;
begin
  select full_name into v_name from profiles
   where id = p_user and (role_key <> 'super_admin' or is_super_admin());
  if v_name is null then return null; end if;
  perform set_password(p_user, p_hash);
  perform write_audit('password_reset', 'profiles', p_user::text, '{}');
  return v_name;
end $$;

-- Whether AI can be used. The key's last characters and the provider are only for people who may see them.
create function nexus.ai_status() returns jsonb
language sql stable security definer set search_path = nexus, pg_temp as $$
  select json_build_object('connected', i.status = 'connected' and c.hint is not null)::jsonb
    || case when has_permission('integrations', 'view') then jsonb_build_object('config',
         case when i.config ? 'provider' then i.config end, 'hint', c.hint,
         'lastSuccessAt', i.last_success_at, 'lastError', i.last_error) else '{}' end
  from integrations i left join integration_credentials c on c.integration_key = i.key where i.key = 'ai'
$$;

revoke execute on function
  nexus.ai_status(), nexus.from_base64url(text), nexus.read_password_hash(), nexus.seal_passwords(),
  nexus.enter(bytea, text[], boolean, boolean), nexus.sign_in_settings(text, text),
  nexus.sign_in(text, text, bytea, bytea, bytea), nexus.own_password_settings(),
  nexus.change_password(bytea, text, bytea), nexus.user_sessions(uuid), nexus.revoke_sessions(uuid),
  nexus.reset_user_password(uuid, text) from public;
grant execute on function
  nexus.ai_status(), nexus.own_password_settings(), nexus.change_password(bytea, text, bytea),
  nexus.user_sessions(uuid), nexus.revoke_sessions(uuid), nexus.reset_user_password(uuid, text)
to nexus_app;
