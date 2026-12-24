-- Workbook versions, source rows, mappings, reports, documents, integrations and jobs.

create table nexus.master_workbooks (
  id uuid primary key default gen_random_uuid(),
  kind text not null unique check (kind in ('requirement_status', 'ctadel_metrics')),
  name text not null
);
insert into nexus.master_workbooks (kind, name) values
  ('requirement_status', 'Training Requirement Status'),
  ('ctadel_metrics', 'CTaDel Metrics');

create table nexus.workbook_versions (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references nexus.master_workbooks (id),
  version_no int not null,
  file_name text not null,
  storage_path text not null,
  sha256 text not null,
  size_bytes bigint not null,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'processing', 'preview', 'applied', 'failed', 'rejected')),
  is_active boolean not null default false,
  uploaded_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workbook_id, version_no)
);
create unique index workbook_versions_active_key on nexus.workbook_versions (workbook_id) where is_active;

create table nexus.source_records (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references nexus.master_workbooks (id),
  sheet_name text not null,
  match_key text not null,
  requirement_id uuid references nexus.training_requirements (id),
  batch_id uuid references nexus.training_batches (id),
  missing_since_version uuid references nexus.workbook_versions (id),
  created_at timestamptz not null default now()
);
create index source_records_match_idx on nexus.source_records (workbook_id, sheet_name, match_key);
create index source_records_requirement_idx on nexus.source_records (requirement_id);
create index source_records_batch_idx on nexus.source_records (batch_id);

-- Every row exactly as read. row_number is a pointer into that file only, never an identity.
create table nexus.source_record_versions (
  id uuid primary key default gen_random_uuid(),
  source_record_id uuid not null references nexus.source_records (id),
  version_id uuid not null references nexus.workbook_versions (id),
  row_number int not null,
  cells jsonb not null,
  content_hash text not null,
  unique (source_record_id, version_id)
);
create index source_record_versions_version_idx on nexus.source_record_versions (version_id);

-- Links between the two workbooks exist only where a person confirmed them.
create table nexus.record_links (
  id uuid primary key default gen_random_uuid(),
  requirement_record_id uuid not null references nexus.source_records (id),
  metrics_record_id uuid not null references nexus.source_records (id),
  confirmed_by uuid not null references nexus.profiles (id),
  confirmed_at timestamptz not null default now(),
  unique (requirement_record_id, metrics_record_id)
);
create index record_links_metrics_idx on nexus.record_links (metrics_record_id);

create table nexus.import_runs (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references nexus.workbook_versions (id),
  status text not null check (status in ('running', 'preview', 'applied', 'failed', 'rolled_back')),
  summary jsonb not null default '{}',
  error text,
  confirmed_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index import_runs_version_idx on nexus.import_runs (version_id);

create table nexus.import_changes (
  id uuid primary key default gen_random_uuid(),
  import_run_id uuid not null references nexus.import_runs (id),
  source_record_id uuid references nexus.source_records (id),
  change_type text not null
    check (change_type in ('new', 'modified', 'unchanged', 'possible_deletion', 'ambiguous')),
  sheet_name text not null,
  row_number int,
  before_cells jsonb,
  after_cells jsonb,
  issues text[] not null default '{}'
);
create index import_changes_run_idx on nexus.import_changes (import_run_id, change_type);
create index import_changes_record_idx on nexus.import_changes (source_record_id);

create table nexus.column_mappings (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references nexus.master_workbooks (id),
  sheet_name text not null,
  source_header text not null,
  occurrence int not null default 1,
  target_field text not null,
  unique (workbook_id, sheet_name, source_header, occurrence)
);

create table nexus.status_mappings (
  source_status text primary key,
  status_key text not null references nexus.training_statuses (key)
);

create table nexus.reporting_sources (
  report_type text primary key check (report_type in ('monthly', 'annual')),
  workbook_id uuid not null references nexus.master_workbooks (id),
  updated_at timestamptz not null default now()
);

create table nexus.document_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null
);

create table nexus.template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references nexus.document_templates (id),
  version_no int not null,
  storage_path text not null,
  sha256 text not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (template_id, version_no)
);
create unique index template_versions_active_key on nexus.template_versions (template_id) where is_active;

create table nexus.documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'vendor_enquiry', 'vendor_quotation', 'trainer_profile', 'trainer_evaluation',
    'training_feedback', 'monthly_excel', 'monthly_powerpoint', 'annual_excel',
    'annual_powerpoint', 'master_workbook')),
  file_name text not null,
  storage_path text not null unique,
  content_type text not null,
  size_bytes bigint not null,
  sha256 text not null,
  course_title text,
  account_id uuid references nexus.accounts (id),
  vendor_id uuid references nexus.vendors (id),
  trainer_id uuid references nexus.trainers (id),
  evaluation_id uuid references nexus.trainer_evaluations (id),
  feedback_id uuid references nexus.training_feedback (id),
  archived_at timestamptz,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now()
);
create index documents_kind_idx on nexus.documents (kind, created_at desc);
create index documents_account_idx on nexus.documents (account_id);
create index documents_vendor_idx on nexus.documents (vendor_id);

create table nexus.report_runs (
  id uuid primary key default gen_random_uuid(),
  report_type text not null check (report_type in ('monthly', 'annual')),
  year int not null check (year between 2000 and 2100),
  month int check (month between 1 and 12),
  status text not null check (status in ('running', 'ready', 'failed')),
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  check ((report_type = 'monthly') = (month is not null))
);
create index report_runs_period_idx on nexus.report_runs (report_type, year, month);

create table nexus.report_snapshots (
  report_run_id uuid primary key references nexus.report_runs (id),
  totals jsonb not null,
  rows jsonb not null
);

create table nexus.report_discrepancies (
  id uuid primary key default gen_random_uuid(),
  report_run_id uuid not null references nexus.report_runs (id),
  check_name text not null,
  message text not null,
  details jsonb not null default '{}'
);
create index report_discrepancies_run_idx on nexus.report_discrepancies (report_run_id);

create table nexus.integrations (
  key text primary key check (key in ('microsoft_forms', 'sharepoint', 'onedrive', 'ai')),
  name text not null,
  status text not null default 'not_connected'
    check (status in ('not_connected', 'connected', 'error')),
  account_label text,
  config jsonb not null default '{}',
  last_success_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
insert into nexus.integrations (key, name) values
  ('microsoft_forms', 'Microsoft Forms'), ('sharepoint', 'SharePoint'),
  ('onedrive', 'OneDrive'), ('ai', 'External AI');

-- No policy and no grant for nexus_app: only trusted server code can read this table.
create table nexus.integration_credentials (
  integration_key text primary key references nexus.integrations (key),
  ciphertext bytea not null,
  hint text,
  updated_at timestamptz not null default now()
);

create table nexus.forms_connections (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  external_form_id text not null unique,
  mapping jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table nexus.sync_runs (
  id uuid primary key default gen_random_uuid(),
  integration_key text not null references nexus.integrations (key),
  status text not null check (status in ('running', 'succeeded', 'failed')),
  message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index sync_runs_integration_idx on nexus.sync_runs (integration_key, started_at desc);

create table nexus.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  progress int not null default 0 check (progress between 0 and 100),
  error text,
  created_by uuid references nexus.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_created_by_idx on nexus.jobs (created_by, created_at desc);

-- Row-level security for every table in the last two migrations ------------
-- select needs `view`; insert needs p_insert; update needs p_update. Nothing is deletable
-- except plain link rows.
create function pg_temp.protect(p_tables text[], p_module text, p_insert text, p_update text,
                                p_delete boolean default false)
returns void language plpgsql as $$
declare t text;
begin
  foreach t in array p_tables loop
    execute format('alter table nexus.%I enable row level security', t);
    execute format('create policy %I on nexus.%I for select to nexus_app
      using ((select nexus.has_permission(%L, ''view'')))', t || '_read', t, p_module);
    execute format('create policy %I on nexus.%I for insert to nexus_app
      with check ((select nexus.has_permission(%L, %L)))', t || '_insert', t, p_module, p_insert);
    execute format('create policy %I on nexus.%I for update to nexus_app
      using ((select nexus.has_permission(%L, %L)))
      with check ((select nexus.has_permission(%L, %L)))',
      t || '_update', t, p_module, p_update, p_module, p_update);
    execute format('grant select, insert, update on nexus.%I to nexus_app', t);
    if p_delete then
      execute format('create policy %I on nexus.%I for delete to nexus_app
        using ((select nexus.has_permission(%L, %L)))', t || '_delete', t, p_module, p_update);
      execute format('grant delete on nexus.%I to nexus_app', t);
    end if;
  end loop;
end $$;

select pg_temp.protect(array['vendors', 'vendor_contacts', 'trainers'], 'vendors', 'create', 'edit');
select pg_temp.protect(array['vendor_aliases', 'trainer_aliases', 'vendor_trainers'],
  'vendors', 'edit', 'edit', true);
select pg_temp.protect(array['vendor_quotations', 'commercial_records'],
  'vendor_commercials', 'create', 'edit');
select pg_temp.protect(array['vendor_enquiries', 'enquiry_recipients'],
  'vendor_enquiry', 'create', 'edit');
select pg_temp.protect(array['trainer_evaluations', 'evaluation_ratings', 'evaluation_evaluators'],
  'trainer_evaluation', 'create', 'edit');
select pg_temp.protect(array['training_feedback', 'feedback_responses'],
  'training_feedback', 'create', 'edit');
select pg_temp.protect(array['report_runs', 'report_snapshots', 'report_discrepancies'],
  'training_reports', 'create', 'create');
select pg_temp.protect(array['training_sessions', 'attendance_records'],
  'attendance', 'manage', 'manage');
select pg_temp.protect(array['master_workbooks', 'workbook_versions', 'source_records',
  'source_record_versions', 'record_links', 'import_runs', 'import_changes', 'column_mappings',
  'status_mappings', 'reporting_sources'], 'master_data', 'manage', 'manage');
select pg_temp.protect(array['integrations', 'forms_connections', 'sync_runs'],
  'integrations', 'manage', 'manage');
select pg_temp.protect(array['documents'], 'documents', 'create', 'edit');
select pg_temp.protect(array['document_templates', 'template_versions'],
  'documents', 'manage', 'manage');

alter table nexus.integration_credentials enable row level security;

-- Training records feed several modules, so any of them grants read access.
create function nexus.can_read_training() returns boolean
language sql stable security definer set search_path = nexus, pg_temp as $$
  select has_permission('dashboard', 'view') or has_permission('training_reports', 'view')
      or has_permission('training_feedback', 'view') or has_permission('vendor_enquiry', 'view')
      or has_permission('master_data', 'view')
$$;
revoke execute on function nexus.can_read_training() from public;
grant execute on function nexus.can_read_training() to nexus_app;

do $$
declare t text;
begin
  foreach t in array array['accounts', 'account_aliases', 'training_statuses', 'training_categories',
                           'training_requirements', 'training_batches', 'batch_trainers'] loop
    execute format('alter table nexus.%I enable row level security', t);
    execute format('create policy %I on nexus.%I for select to nexus_app
      using ((select nexus.can_read_training()))', t || '_read', t);
    execute format('grant select, insert, update on nexus.%I to nexus_app', t);
    execute format('create policy %I on nexus.%I for insert to nexus_app
      with check ((select nexus.has_permission(''master_data'', ''manage'')))', t || '_insert', t);
    execute format('create policy %I on nexus.%I for update to nexus_app
      using ((select nexus.has_permission(''master_data'', ''manage'')))
      with check ((select nexus.has_permission(''master_data'', ''manage'')))', t || '_update', t);
  end loop;
end $$;

-- Intake creates requirements too.
create policy training_requirements_intake on nexus.training_requirements for insert to nexus_app
  with check ((select nexus.has_permission('vendor_enquiry', 'create')));
create policy training_requirements_intake_edit on nexus.training_requirements for update to nexus_app
  using ((select nexus.has_permission('vendor_enquiry', 'edit')))
  with check ((select nexus.has_permission('vendor_enquiry', 'edit')));

alter table nexus.jobs enable row level security;
create policy jobs_read on nexus.jobs for select to nexus_app
  using (created_by = nexus.current_user_id() or (select nexus.is_super_admin()));
create policy jobs_insert on nexus.jobs for insert to nexus_app
  with check (created_by = nexus.current_user_id());
grant select, insert on nexus.jobs to nexus_app;

-- updated_at and audit triggers --------------------------------------------
do $$
declare t text;
begin
  for t in select table_name from information_schema.columns
           where table_schema = 'nexus' and column_name = 'updated_at'
             and table_name in (select tablename from pg_tables where schemaname = 'nexus')
             and table_name not in ('profiles') loop
    execute format('create trigger %I before update on nexus.%I
      for each row execute function nexus.touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['accounts', 'vendors', 'vendor_contacts', 'trainers',
      'training_requirements', 'training_batches', 'vendor_enquiries', 'vendor_quotations',
      'commercial_records', 'trainer_evaluations', 'training_feedback', 'workbook_versions',
      'import_runs', 'record_links', 'column_mappings', 'documents', 'template_versions',
      'report_runs', 'integrations', 'integration_credentials'] loop
    execute format('create trigger %I after insert or update or delete on nexus.%I
      for each row execute function nexus.audit_row(''names'')', t || '_audit', t);
  end loop;
end $$;
