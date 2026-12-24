-- Phase 3. Generated documents, uploaded workbooks and the CTaDel Metrics import.

-- Files live in the database: the free plan has no automatic backups, so one dump saves them too.
create table nexus.stored_files (
  path text primary key,
  data bytea not null check (octet_length(data) between 1 and 20971520),
  created_at timestamptz not null default now()
);
alter table nexus.stored_files enable row level security;
-- The subqueries run under the reader's own access, so a file is as visible as its record.
create policy stored_files_read on nexus.stored_files for select to nexus_app using (
  exists (select 1 from nexus.documents d where d.storage_path = path)
  or exists (select 1 from nexus.workbook_versions v where v.storage_path = path));
create policy stored_files_insert on nexus.stored_files for insert to nexus_app with check (
  (select nexus.has_permission('trainer_evaluation', 'create'))
  or (select nexus.has_permission('trainer_evaluation', 'edit'))
  or (select nexus.has_permission('training_feedback', 'create'))
  or (select nexus.has_permission('training_reports', 'create'))
  or (select nexus.has_permission('master_data', 'manage')));
grant select, insert on nexus.stored_files to nexus_app;
create index workbook_versions_path_idx on nexus.workbook_versions (storage_path);

-- A document follows the permissions of the module it came from.
create function nexus.document_module(p_kind text) returns text
language sql immutable set search_path = nexus, pg_temp as $$
  select case p_kind
    when 'vendor_enquiry' then 'vendor_enquiry'
    when 'vendor_quotation' then 'vendor_commercials'
    when 'trainer_profile' then 'vendors'
    when 'trainer_evaluation' then 'trainer_evaluation'
    when 'training_feedback' then 'training_feedback'
    when 'master_workbook' then 'master_data'
    else 'training_reports' end
$$;
revoke execute on function nexus.document_module(text) from public;
grant execute on function nexus.document_module(text) to nexus_app;

drop policy documents_read on nexus.documents;
drop policy documents_insert on nexus.documents;
create policy documents_read on nexus.documents for select to nexus_app
  using (nexus.has_permission(nexus.document_module(kind), 'view'));
create policy documents_insert on nexus.documents for insert to nexus_app
  with check (nexus.has_permission(nexus.document_module(kind), 'create')
              or nexus.has_permission(nexus.document_module(kind), 'edit'));
create index documents_evaluation_idx on nexus.documents (evaluation_id);
create index documents_feedback_idx on nexus.documents (feedback_id);

alter table nexus.trainer_evaluations add column mode_details text;

-- What the Metrics sheet records about a batch. The two workbooks are never merged, so each batch
-- says which one it came from.
alter table nexus.training_batches
  add column source text check (source in ('ctadel_metrics', 'requirement_status')),
  add column trainer_name text,
  add column feedback_admin numeric(4, 2) check (feedback_admin between 0 and 5),
  add column feedback_material numeric(4, 2) check (feedback_material between 0 and 5),
  add column feedback_trainer numeric(4, 2) check (feedback_trainer between 0 and 5),
  add column overall_rating numeric(4, 2) check (overall_rating between 0 and 5),
  -- Source values that could not be read as a number or date, in words.
  add column source_notes text[] not null default '{}';
