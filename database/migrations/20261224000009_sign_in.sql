-- Passwords and sessions. The app role cannot read either table: only the server's own
-- sign-in code and the functions below reach them.

create table nexus.passwords (
  user_id uuid primary key references nexus.profiles (id) on delete cascade,
  hash text not null check (hash like 'scrypt$%'),
  changed_at timestamptz not null default now()
);

-- Only a SHA-256 of each session token is kept, so a copy of this table signs nobody in.
create table nexus.sessions (
  token_hash bytea primary key check (length(token_hash) = 32),
  user_id uuid not null references nexus.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index sessions_user_idx on nexus.sessions (user_id);

alter table nexus.passwords enable row level security;
alter table nexus.sessions enable row level security;

-- Saves a password and signs that person out everywhere. People change their own; someone who
-- manages users sets a temporary one, and only a Super Admin does so for a Super Admin.
create function nexus.set_password(p_user uuid, p_hash text) returns void
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  if p_user = current_user_id() then
    if not exists (select 1 from profiles where id = p_user and is_active) then
      raise exception 'This account is not active' using errcode = '42501';
    end if;
    update profiles set must_change_password = false where id = p_user;
  else
    if not (has_permission('administration', 'edit')
            or (has_permission('administration', 'create')
                and not exists (select 1 from passwords where user_id = p_user)))
       or (not is_super_admin()
           and exists (select 1 from profiles where id = p_user and role_key = 'super_admin')) then
      raise exception 'You do not have permission to set this password' using errcode = '42501';
    end if;
    update profiles set must_change_password = true where id = p_user;
  end if;
  insert into passwords (user_id, hash) values (p_user, p_hash)
  on conflict (user_id) do update set hash = excluded.hash, changed_at = now();
  delete from sessions where user_id = p_user;
end $$;

-- Someone made inactive is signed out at once.
create function nexus.end_sessions() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  delete from sessions where user_id = new.id;
  return null;
end $$;
create trigger profiles_end_sessions after update on nexus.profiles
  for each row when (old.is_active and not new.is_active) execute function nexus.end_sessions();

-- set_password now does this, so a temporary password cannot be kept by skipping a step.
drop function nexus.mark_password_changed();

revoke execute on function nexus.set_password(uuid, text), nexus.end_sessions() from public;
grant execute on function nexus.set_password(uuid, text) to nexus_app;
