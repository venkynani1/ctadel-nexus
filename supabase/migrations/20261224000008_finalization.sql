-- Phase 6. Document repository, attendance sheets, AI assistant and a clearer audit log.

-- Names of colleagues beside their work. Emails and roles stay with Administration.
create function nexus.person_name(p_id uuid) returns text
language sql stable security definer set search_path = nexus, pg_temp as $$
  select full_name from profiles where id = p_id
    and exists (select 1 from profiles where id = current_user_id() and is_active)
$$;
revoke execute on function nexus.person_name(uuid) from public;
grant execute on function nexus.person_name(uuid) to nexus_app;

-- Document repository --------------------------------------------------------

-- Quotations and trainer profiles arrive as files. People who may add documents can save them for
-- a module they can see.
create function nexus.may_add_document(p_kind text) returns boolean
language sql stable set search_path = nexus, pg_temp as $$
  select has_permission(document_module(p_kind), 'create')
      or has_permission(document_module(p_kind), 'edit')
      or (p_kind in ('vendor_quotation', 'trainer_profile') and has_permission('documents', 'create')
          and has_permission(document_module(p_kind), 'view'))
$$;
revoke execute on function nexus.may_add_document(text) from public;
grant execute on function nexus.may_add_document(text) to nexus_app;
drop policy documents_insert on nexus.documents;
create policy documents_insert on nexus.documents for insert to nexus_app
  with check (nexus.may_add_document(kind));
create policy stored_files_insert_uploads on nexus.stored_files for insert to nexus_app with check (
  (select nexus.may_add_document('vendor_quotation')) or (select nexus.may_add_document('trainer_profile')));
-- A stored document never changes. It can only be archived and brought back.
revoke update on nexus.documents from nexus_app;
grant update (archived_at) on nexus.documents to nexus_app;
create index documents_created_idx on nexus.documents (created_at desc);
create index documents_trainer_idx on nexus.documents (trainer_id);

-- The same rule as before, worked out once for each query and not once for each document.
create function nexus.readable_document_kinds() returns text[]
language sql stable set search_path = nexus, pg_temp as $$
  select coalesce(array_agg(k), '{}') from unnest(array['vendor_enquiry', 'vendor_quotation',
    'trainer_profile', 'trainer_evaluation', 'training_feedback', 'monthly_excel',
    'monthly_powerpoint', 'annual_excel', 'annual_powerpoint', 'master_workbook']) k
  where has_permission(document_module(k), 'view')
$$;
revoke execute on function nexus.readable_document_kinds() from public;
grant execute on function nexus.readable_document_kinds() to nexus_app;
drop policy documents_read on nexus.documents;
create policy documents_read on nexus.documents for select to nexus_app
  using (kind = any ((select nexus.readable_document_kinds())::text[]));

-- Everything the repository lists. It runs under the reader's own access, so each entry is as
-- visible as the record behind it.
create view nexus.repository_items with (security_invoker = true) as
  select 'document' as source, d.id, d.kind, d.file_name as name,
         lower(substring(d.file_name from '\.([^.]+)$')) as file_type, d.size_bytes,
         d.course_title as course, coalesce(a.name, ba.name) as account,
         coalesce(v.name, e.vendor_name) as vendor,
         coalesce(t.full_name, e.trainer_name, f.trainer_name) as trainer,
         d.created_by, d.created_at, d.archived_at,
         d.evaluation_id, d.feedback_id, r.year as report_year, r.month as report_month
  from nexus.documents d
  left join nexus.account_names a on a.id = d.account_id
  left join nexus.vendors v on v.id = d.vendor_id
  left join nexus.trainers t on t.id = d.trainer_id
  left join nexus.trainer_evaluations e on e.id = d.evaluation_id
  left join nexus.training_feedback f on f.id = d.feedback_id
  left join nexus.training_batches b on b.id = f.batch_id
  left join nexus.account_names ba on ba.id = b.account_id
  left join nexus.report_runs r on r.id = d.report_run_id
  union all
  select 'workbook', w.id, 'master_workbook', w.file_name,
         lower(substring(w.file_name from '\.([^.]+)$')), w.size_bytes, null, null, null, null,
         w.uploaded_by, w.created_at, null, null, null, null, null
  from nexus.workbook_versions w where w.status = 'applied'
  union all
  select 'enquiry', q.id, 'vendor_enquiry', q.subject, null, null, r.course_title, a.name,
         (select string_agg(distinct v.name, ', ') from nexus.enquiry_recipients x
            join nexus.vendor_contacts c on c.id = x.contact_id
            join nexus.vendors v on v.id = c.vendor_id where x.enquiry_id = q.id),
         null, q.created_by, q.created_at, null, null, null, null, null
  from nexus.vendor_enquiries q
  left join nexus.training_requirements r on r.id = q.requirement_id
  left join nexus.account_names a on a.id = r.account_id;
grant select on nexus.repository_items to nexus_app;

-- Attendance -----------------------------------------------------------------

-- The attendance sheet of the Metrics workbook holds one block for each training. A block is kept
-- as it was imported: a changed block is added beside the old one, and only one of them is current.
-- The two tables below were still empty and could not hold a block without a matching training.
drop table nexus.attendance_records;
drop table nexus.training_sessions;

create table nexus.attendance_sheets (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references nexus.workbook_versions (id),
  title text not null,
  source_row int not null,
  first_date date not null,
  last_date date not null,
  content_hash text not null unique,
  is_current boolean not null default true,
  -- Set when exactly one training of the same workbook has this title and dates that overlap.
  batch_id uuid references nexus.training_batches (id),
  created_at timestamptz not null default now()
);
create index attendance_sheets_batch_idx on nexus.attendance_sheets (batch_id);
create index attendance_sheets_version_idx on nexus.attendance_sheets (version_id);

create table nexus.attendance_people (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid not null references nexus.attendance_sheets (id),
  position int not null,
  employee_id text,
  employee_name text,
  -- The Status column as written, and whether it says the person met the minimum.
  source_status text,
  met_minimum boolean,
  unique (sheet_id, position)
);

create table nexus.training_sessions (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid not null references nexus.attendance_sheets (id),
  position int not null,
  session_date date not null,
  unique (sheet_id, position)
);

create table nexus.attendance_records (
  session_id uuid not null references nexus.training_sessions (id),
  person_id uuid not null references nexus.attendance_people (id),
  source_value text not null,
  is_present boolean,
  primary key (session_id, person_id)
);
create index attendance_records_person_idx on nexus.attendance_records (person_id);

do $$
declare t text;
begin
  foreach t in array array['attendance_sheets', 'attendance_people', 'training_sessions',
                           'attendance_records'] loop
    execute format('alter table nexus.%I enable row level security', t);
    -- They arrive with a workbook, so whoever imports the workbook also reads and writes them.
    execute format('create policy %I on nexus.%I for select to nexus_app
      using ((select nexus.has_permission(''attendance'', ''view''))
             or (select nexus.has_permission(''master_data'', ''manage'')))', t || '_read', t);
    execute format('create policy %I on nexus.%I for insert to nexus_app
      with check ((select nexus.has_permission(''master_data'', ''manage'')))', t || '_insert', t);
    execute format('grant select, insert on nexus.%I to nexus_app', t);
  end loop;
end $$;
create policy attendance_sheets_update on nexus.attendance_sheets for update to nexus_app
  using ((select nexus.has_permission('master_data', 'manage')))
  with check ((select nexus.has_permission('master_data', 'manage')));
grant update (is_current, batch_id, source_row) on nexus.attendance_sheets to nexus_app;

-- AI assistant ---------------------------------------------------------------

insert into nexus.permissions (module, action)
  select 'assistant', a from unnest(array['view', 'create', 'edit', 'export', 'manage']) a;
insert into nexus.role_permissions (role_key, module, action)
  values ('admin', 'assistant', 'view'), ('viewer', 'assistant', 'view');

-- Audit log ------------------------------------------------------------------

-- What an entry is about, by name. Only for people who can read the log.
create function nexus.audit_label(p_entity text, p_id text) returns text
language plpgsql stable security definer set search_path = nexus, pg_temp as $$
declare v_label text;
begin
  if not has_permission('administration', 'view') then return null; end if;
  if p_entity = 'integrations' then
    return (select name from integrations where key = p_id);
  end if;
  if p_id is null or p_id !~ '^[0-9a-f-]{36}$' then return null; end if;
  execute case p_entity
    when 'vendors' then 'select name from vendors where id = $1'
    when 'accounts' then 'select name from accounts where id = $1'
    when 'trainers' then 'select full_name from trainers where id = $1'
    when 'vendor_contacts' then 'select c.name || '' ('' || v.name || '')'' from vendor_contacts c join vendors v on v.id = c.vendor_id where c.id = $1'
    when 'vendor_quotations' then 'select q.course_title || '' ('' || v.name || '')'' from vendor_quotations q join vendors v on v.id = q.vendor_id where q.id = $1'
    when 'training_requirements' then 'select course_title from training_requirements where id = $1'
    when 'training_batches' then 'select course_title from training_batches where id = $1'
    when 'vendor_enquiries' then 'select subject from vendor_enquiries where id = $1'
    when 'trainer_evaluations' then 'select trainer_name || '', '' || course_title from trainer_evaluations where id = $1'
    when 'training_feedback' then 'select course_title from training_feedback where id = $1'
    when 'documents' then 'select file_name from documents where id = $1'
    when 'workbook_versions' then 'select file_name from workbook_versions where id = $1'
    when 'report_runs' then 'select case when month is null then ''Annual '' || year else to_char(make_date(year, month, 1), ''FMMonth YYYY'') end from report_runs where id = $1'
    when 'forms_connections' then 'select name from forms_connections where id = $1'
    else 'select null::text where $1 is not null' end
  into v_label using p_id::uuid;
  return v_label;
end $$;
revoke execute on function nexus.audit_label(text, text) from public;
grant execute on function nexus.audit_label(text, text) to nexus_app;

-- The records whose name fits a search of the log.
create function nexus.audit_matches(p_like text) returns setof text
language sql stable security definer set search_path = nexus, pg_temp as $$
  select id::text from (
    select id, name from vendors union all select id, name from accounts
    union all select id, full_name from trainers union all select id, name from vendor_contacts
    union all select id, course_title from vendor_quotations
    union all select id, course_title from training_requirements
    union all select id, course_title from training_batches
    union all select id, subject from vendor_enquiries
    union all select id, trainer_name || ', ' || course_title from trainer_evaluations
    union all select id, course_title from training_feedback
    union all select id, file_name from documents union all select id, file_name from workbook_versions
    union all select id, name from forms_connections
  ) x where name ilike p_like and has_permission('administration', 'view')
$$;
revoke execute on function nexus.audit_matches(text) from public;
grant execute on function nexus.audit_matches(text) to nexus_app;

-- An import writes hundreds of trainings. Each change is already kept with the import, so the log
-- gets one entry for the import and not one for each row.
create function nexus.importing() returns boolean language sql stable as $$
  select coalesce(current_setting('nexus.importing', true), '') = 'on'
$$;
revoke execute on function nexus.importing() from public;
grant execute on function nexus.importing() to nexus_app;
do $$
declare t text;
begin
  foreach t in array array['training_batches', 'commercial_records', 'accounts'] loop
    execute format('drop trigger %I on nexus.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on nexus.%I
      for each row when (not nexus.importing()) execute function nexus.audit_row(''names'')',
      t || '_audit', t);
  end loop;
  foreach t in array array['vendor_aliases', 'account_aliases', 'vendor_trainers',
                           'workbook_sources'] loop
    execute format('create trigger %I after insert or update or delete on nexus.%I
      for each row execute function nexus.audit_row(''names'')', t || '_audit', t);
  end loop;
end $$;
create index audit_logs_actor_idx on nexus.audit_logs (actor_email, id desc);

-- As before, and it also clears counters nobody has touched for a day, so the table stays small.
create or replace function nexus.hit_rate_limit(p_bucket text, p_max int, p_window interval)
returns boolean language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_hits int;
begin
  delete from rate_limits where bucket in (
    select bucket from rate_limits where window_start < now() - interval '1 day' and bucket <> p_bucket
    limit 100 for update skip locked);
  insert into rate_limits as r (bucket, window_start, hits) values (p_bucket, now(), 1)
  on conflict (bucket) do update set
    hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;
