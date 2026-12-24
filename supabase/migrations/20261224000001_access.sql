-- Access control, audit trail and system tables.
--
-- Everything lives in the `nexus` schema, which Supabase's Data API does not expose.
-- The server connects as the database owner and switches to `nexus_app` for each request,
-- so row-level security always applies to work done on behalf of a user.

create schema if not exists nexus;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'nexus_app') then
    create role nexus_app nologin;
  end if;
  execute format('grant nexus_app to %I', current_user);
end $$;

grant usage on schema nexus to nexus_app;

-- The signed-in user, set by the server at the start of each transaction.
create function nexus.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('nexus.user_id', true), '')::uuid
$$;

create table nexus.roles (
  key text primary key,
  name text not null,
  description text not null,
  sort_order int not null
);

create table nexus.permissions (
  module text not null,
  action text not null check (action in ('view', 'create', 'edit', 'export', 'manage')),
  primary key (module, action)
);

create table nexus.role_permissions (
  role_key text not null references nexus.roles (key),
  module text not null,
  action text not null,
  primary key (role_key, module, action),
  foreign key (module, action) references nexus.permissions (module, action)
);

create table nexus.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  email text not null,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  role_key text not null references nexus.roles (key),
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on nexus.profiles (lower(email));
create index profiles_role_idx on nexus.profiles (role_key);

-- Per-person exceptions to the role: granted = true adds, false removes.
create table nexus.user_permissions (
  user_id uuid not null references nexus.profiles (id),
  module text not null,
  action text not null,
  granted boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, module, action),
  foreign key (module, action) references nexus.permissions (module, action)
);

create table nexus.audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'
);
create index audit_logs_time_idx on nexus.audit_logs (occurred_at desc);
create index audit_logs_entity_idx on nexus.audit_logs (entity, entity_id);

create table nexus.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references nexus.profiles (id),
  updated_at timestamptz not null default now()
);

create table nexus.rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hits int not null
);

-- Permission checks --------------------------------------------------------

create function nexus.is_super_admin() returns boolean
language sql stable security definer set search_path = nexus, pg_temp as $$
  select exists (
    select 1 from profiles
    where id = current_user_id() and is_active and role_key = 'super_admin'
  )
$$;

create function nexus.has_permission(p_module text, p_action text) returns boolean
language sql stable security definer set search_path = nexus, pg_temp as $$
  select coalesce((
    select case
      when not p.is_active then false
      when p.role_key = 'super_admin' then true
      else coalesce(
        (select up.granted from user_permissions up
          where up.user_id = p.id and up.module = p_module and up.action = p_action),
        exists (select 1 from role_permissions rp
          where rp.role_key = p.role_key and rp.module = p_module and rp.action = p_action))
      end
    from profiles p where p.id = current_user_id()
  ), false)
$$;

-- Audit --------------------------------------------------------------------

create function nexus.write_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb)
returns void
language sql security definer set search_path = nexus, pg_temp as $$
  insert into audit_logs (actor_id, actor_email, action, entity, entity_id, details)
  values (
    current_user_id(),
    (select email from profiles where id = current_user_id()),
    p_action, p_entity, p_entity_id, coalesce(p_details, '{}')
  )
$$;

-- Records which columns changed. Values are kept only for the access tables, so personal
-- data and prices never leak into the log.
create function nexus.audit_row() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changed jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key,
             case when tg_argv[0] = 'values'
               then jsonb_build_object('from', v_old -> n.key, 'to', n.value)
               else 'true'::jsonb end)
      into v_changed
      from jsonb_each(v_new) n
     where n.value is distinct from v_old -> n.key and n.key <> 'updated_at';
    if v_changed is null then return null; end if;
  elsif tg_argv[0] = 'values' then
    v_changed := v_row;
  end if;
  perform write_audit(lower(tg_op), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'role_key', v_row ->> 'key'),
    coalesce(v_changed, '{}'));
  return null;
end $$;

create function nexus.reject_change() returns trigger
language plpgsql as $$
begin
  raise exception 'The audit log cannot be changed' using errcode = '42501';
end $$;
create trigger audit_logs_append_only before update or delete or truncate on nexus.audit_logs
  for each statement execute function nexus.reject_change();

create function nexus.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Guards -------------------------------------------------------------------

-- Only a Super Admin can create, change or remove a Super Admin, and one active
-- Super Admin must always remain.
create function nexus.guard_profile() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  if current_user_id() is not null and not is_super_admin()
     and (new.role_key = 'super_admin' or (tg_op = 'UPDATE' and old.role_key = 'super_admin'))
     and (tg_op = 'INSERT' or (new.role_key, new.is_active, new.email) is distinct from
                              (old.role_key, old.is_active, old.email)) then
    raise exception 'Only a Super Admin can change a Super Admin' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.role_key = 'super_admin' and old.is_active
     and (new.role_key <> 'super_admin' or not new.is_active) then
    -- Serialise so two Super Admins cannot demote each other at the same moment.
    perform pg_advisory_xact_lock(hashtext('nexus.super_admin'));
    if not exists (select 1 from profiles
                   where id <> new.id and role_key = 'super_admin' and is_active) then
      raise exception 'At least one active Super Admin is required' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before insert or update on nexus.profiles
  for each row execute function nexus.guard_profile();

-- Permission rows can only be changed by a Super Admin, whoever holds administration rights.
create function nexus.guard_permissions() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  if current_user_id() is not null and not is_super_admin() then
    raise exception 'Only a Super Admin can change permissions' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger user_permissions_guard before insert or update or delete on nexus.user_permissions
  for each row execute function nexus.guard_permissions();
create trigger role_permissions_guard before insert or update or delete on nexus.role_permissions
  for each row execute function nexus.guard_permissions();

create trigger profiles_touch before update on nexus.profiles
  for each row execute function nexus.touch_updated_at();
create trigger profiles_audit after insert or update on nexus.profiles
  for each row execute function nexus.audit_row('values');
create trigger user_permissions_audit after insert or update or delete on nexus.user_permissions
  for each row execute function nexus.audit_row('values');
create trigger role_permissions_audit after insert or delete on nexus.role_permissions
  for each row execute function nexus.audit_row('values');
create trigger app_settings_audit after insert or update on nexus.app_settings
  for each row execute function nexus.audit_row('names');

-- Self service -------------------------------------------------------------

create function nexus.update_own_name(p_name text) returns void
language sql security definer set search_path = nexus, pg_temp as $$
  update profiles set full_name = trim(p_name) where id = current_user_id() and is_active
$$;

create function nexus.mark_password_changed() returns void
language sql security definer set search_path = nexus, pg_temp as $$
  update profiles set must_change_password = false where id = current_user_id() and is_active
$$;

-- Returns true while the caller is within the limit.
create function nexus.hit_rate_limit(p_bucket text, p_max int, p_window interval) returns boolean
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_hits int;
begin
  insert into rate_limits as r (bucket, window_start, hits) values (p_bucket, now(), 1)
  on conflict (bucket) do update set
    hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;

-- Row-level security -------------------------------------------------------

alter table nexus.roles enable row level security;
alter table nexus.permissions enable row level security;
alter table nexus.role_permissions enable row level security;
alter table nexus.profiles enable row level security;
alter table nexus.user_permissions enable row level security;
alter table nexus.audit_logs enable row level security;
alter table nexus.app_settings enable row level security;
alter table nexus.rate_limits enable row level security;

create policy roles_read on nexus.roles for select to nexus_app using (true);
create policy permissions_read on nexus.permissions for select to nexus_app using (true);
create policy role_permissions_read on nexus.role_permissions for select to nexus_app using (true);
create policy role_permissions_insert on nexus.role_permissions for insert to nexus_app
  with check ((select nexus.is_super_admin()));
create policy role_permissions_delete on nexus.role_permissions for delete to nexus_app
  using ((select nexus.is_super_admin()));

create policy profiles_read on nexus.profiles for select to nexus_app
  using (id = nexus.current_user_id() or (select nexus.has_permission('administration', 'view')));
create policy profiles_insert on nexus.profiles for insert to nexus_app
  with check ((select nexus.has_permission('administration', 'create')));
create policy profiles_update on nexus.profiles for update to nexus_app
  using ((select nexus.has_permission('administration', 'edit')))
  with check ((select nexus.has_permission('administration', 'edit')));

create policy user_permissions_read on nexus.user_permissions for select to nexus_app
  using (user_id = nexus.current_user_id() or (select nexus.has_permission('administration', 'view')));
create policy user_permissions_write on nexus.user_permissions for all to nexus_app
  using ((select nexus.is_super_admin())) with check ((select nexus.is_super_admin()));

create policy audit_logs_read on nexus.audit_logs for select to nexus_app
  using ((select nexus.has_permission('administration', 'view')));

create policy app_settings_read on nexus.app_settings for select to nexus_app
  using ((select nexus.has_permission('settings', 'view')));
create policy app_settings_write on nexus.app_settings for all to nexus_app
  using ((select nexus.has_permission('settings', 'manage')))
  with check ((select nexus.has_permission('settings', 'manage')));

grant select on nexus.roles, nexus.permissions, nexus.audit_logs to nexus_app;
grant select, insert, delete on nexus.role_permissions to nexus_app;
grant select, insert, update on nexus.profiles, nexus.app_settings to nexus_app;
grant select, insert, update, delete on nexus.user_permissions to nexus_app;

revoke execute on all functions in schema nexus from public;
grant execute on function
  nexus.current_user_id(), nexus.is_super_admin(), nexus.has_permission(text, text),
  nexus.write_audit(text, text, text, jsonb), nexus.update_own_name(text),
  nexus.mark_password_changed()
to nexus_app;

-- Reference data -----------------------------------------------------------

insert into nexus.roles values
  ('super_admin', 'Super Admin', 'Full access, including users, permissions and integrations', 1),
  ('admin', 'Admin', 'Runs enquiries, evaluations, feedback and reports', 2),
  ('viewer', 'Viewer', 'Reads dashboards, records and permitted documents', 3);

insert into nexus.permissions (module, action)
select m, a from unnest(array[
  'dashboard', 'vendor_enquiry', 'vendors', 'vendor_commercials', 'trainer_evaluation',
  'training_feedback', 'training_reports', 'attendance', 'master_data', 'integrations',
  'documents', 'administration', 'settings']) m,
  unnest(array['view', 'create', 'edit', 'export', 'manage']) a;

-- Super Admin needs no rows: has_permission always returns true for that role.
insert into nexus.role_permissions (role_key, module, action)
select r, m, a from (values
  ('admin', 'dashboard', array['view']),
  ('admin', 'vendor_enquiry', array['view', 'create', 'edit', 'export']),
  ('admin', 'vendors', array['view', 'export']),
  ('admin', 'vendor_commercials', array['view']),
  ('admin', 'trainer_evaluation', array['view', 'create', 'edit', 'export']),
  ('admin', 'training_feedback', array['view', 'create', 'edit', 'export']),
  ('admin', 'training_reports', array['view', 'create', 'export']),
  ('admin', 'attendance', array['view']),
  ('admin', 'master_data', array['view']),
  ('admin', 'integrations', array['view']),
  ('admin', 'documents', array['view', 'create', 'export']),
  ('viewer', 'dashboard', array['view']),
  ('viewer', 'vendors', array['view']),
  ('viewer', 'training_feedback', array['view']),
  ('viewer', 'training_reports', array['view', 'export']),
  ('viewer', 'documents', array['view', 'export'])
) t(r, m, actions), unnest(actions) a;
