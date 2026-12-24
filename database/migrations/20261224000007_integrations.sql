-- Phase 5. Microsoft sign-in, SharePoint, OneDrive, Forms responses and synchronization.

alter table nexus.integrations drop constraint integrations_key_check;
alter table nexus.integrations add constraint integrations_key_check
  check (key in ('microsoft', 'microsoft_forms', 'sharepoint', 'onedrive', 'ai'));
insert into nexus.integrations (key, name) values ('microsoft', 'Microsoft app registration');

-- Sign-ins are renewed every hour. Connecting and disconnecting are logged by name, so a renewal
-- would only bury the entries that matter.
drop trigger integration_credentials_audit on nexus.integration_credentials;
create trigger integration_credentials_audit after insert or delete on nexus.integration_credentials
  for each row execute function nexus.audit_row('names');

-- Where new files are copied to. The copy in this app always stays the original.
create table nexus.storage_locations (
  purpose text primary key check (purpose in ('documents', 'reports', 'workbooks')),
  integration_key text not null references nexus.integrations (key)
    check (integration_key in ('sharepoint', 'onedrive')),
  drive_id text not null,
  folder_id text not null,
  label text not null,
  updated_at timestamptz not null default now()
);

-- A workbook that people keep in SharePoint or OneDrive. A change to it opens an import preview.
create table nexus.workbook_sources (
  workbook_id uuid primary key references nexus.master_workbooks (id),
  integration_key text not null references nexus.integrations (key)
    check (integration_key in ('sharepoint', 'onedrive')),
  drive_id text not null,
  item_id text not null,
  file_name text not null,
  web_url text,
  -- Microsoft changes this mark whenever the content of the file changes.
  last_content_tag text,
  last_checked_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table nexus.workbook_versions
  add column origin text not null default 'upload' check (origin in ('upload', 'sharepoint', 'onedrive'));

create table nexus.file_copies (
  id uuid primary key default gen_random_uuid(),
  document_id uuid unique references nexus.documents (id),
  workbook_version_id uuid unique references nexus.workbook_versions (id),
  purpose text not null check (purpose in ('documents', 'reports', 'workbooks')),
  status text not null default 'pending' check (status in ('pending', 'sending', 'saved', 'failed')),
  error text,
  web_url text,
  claimed_at timestamptz,
  saved_at timestamptz,
  created_at timestamptz not null default now(),
  check (num_nonnulls(document_id, workbook_version_id) = 1)
);
create index file_copies_open_idx on nexus.file_copies (created_at) where status <> 'saved';

-- The queue is filled by the database, so no way of making a document can forget the copy.
create function nexus.queue_document_copy() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_purpose text := case
  when new.kind in ('trainer_evaluation', 'training_feedback') then 'documents'
  when new.kind in ('monthly_excel', 'monthly_powerpoint', 'annual_excel', 'annual_powerpoint') then 'reports'
end;
begin
  insert into file_copies (document_id, purpose)
    select new.id, purpose from storage_locations where purpose = v_purpose;
  return null;
end $$;
create trigger documents_copy after insert on nexus.documents
  for each row execute function nexus.queue_document_copy();

create function nexus.queue_workbook_copy() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  insert into file_copies (workbook_version_id, purpose)
    select new.id, purpose from storage_locations where purpose = 'workbooks'
  on conflict do nothing;
  return null;
end $$;
-- A workbook that came from SharePoint or OneDrive is already there.
create trigger workbook_versions_copy after update of status on nexus.workbook_versions
  for each row when (new.status = 'applied' and old.status <> 'applied' and new.origin = 'upload')
  execute function nexus.queue_workbook_copy();
revoke execute on function nexus.queue_document_copy(), nexus.queue_workbook_copy() from public;

alter table nexus.sync_runs add column daily boolean not null default false;
-- One synchronization at a time for each service.
create unique index sync_runs_running_key on nexus.sync_runs (integration_key) where status = 'running';

alter table nexus.forms_connections add column active boolean not null default true;
-- Only mapped columns are kept in `answers`: never the names or emails Forms records.
alter table nexus.feedback_responses
  add column connection_id uuid references nexus.forms_connections (id),
  add column training_name text,
  add column left_out boolean not null default false;
create index feedback_responses_training_idx on nexus.feedback_responses (lower(training_name));

do $$
declare t text;
begin
  foreach t in array array['storage_locations', 'workbook_sources', 'file_copies'] loop
    execute format('alter table nexus.%I enable row level security', t);
    execute format('create policy %I on nexus.%I for select to nexus_app
      using ((select nexus.has_permission(''integrations'', ''view'')))', t || '_read', t);
    execute format('grant select on nexus.%I to nexus_app', t);
  end loop;
  foreach t in array array['storage_locations', 'workbook_sources'] loop
    execute format('create policy %I on nexus.%I for insert to nexus_app
      with check ((select nexus.has_permission(''integrations'', ''manage'')))', t || '_insert', t);
    execute format('create policy %I on nexus.%I for update to nexus_app
      using ((select nexus.has_permission(''integrations'', ''manage'')))
      with check ((select nexus.has_permission(''integrations'', ''manage'')))', t || '_update', t);
    execute format('create policy %I on nexus.%I for delete to nexus_app
      using ((select nexus.has_permission(''integrations'', ''manage'')))', t || '_delete', t);
    execute format('grant insert, update, delete on nexus.%I to nexus_app', t);
    execute format('create trigger %I before update on nexus.%I
      for each row execute function nexus.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;
create trigger storage_locations_audit after insert or update or delete on nexus.storage_locations
  for each row execute function nexus.audit_row('names');
create trigger forms_connections_audit after insert or update on nexus.forms_connections
  for each row execute function nexus.audit_row('names');
