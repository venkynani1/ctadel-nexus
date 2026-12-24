-- Phase 4. Training Requirement Status import and the monthly and annual reports.

alter table nexus.training_batches
  add column vendor_name text,
  -- The month a requirement came in. Never used as the month a training ran.
  add column received_month date check (extract(day from received_month) = 1),
  add column received_text text,
  -- Where the row is in the newest imported file. A pointer for people, not an identity.
  add column source_sheet text,
  add column source_row int;
create index training_batches_source_idx on nexus.training_batches (source, source_sheet);

-- A training names its vendor as written in the sheet. The link follows whenever a vendor in the
-- Vendor Database has that name or alias, whichever of the two arrives first.
create function nexus.vendor_by_name(p_name text) returns uuid
language sql stable security definer set search_path = nexus, pg_temp as $$
  select id from (
    select id, 1 as n from vendors where lower(name) = lower(trim(p_name))
    union all select vendor_id, 2 from vendor_aliases where lower(alias) = lower(trim(p_name))
  ) v order by n limit 1
$$;
create function nexus.link_batch_vendor() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
begin
  new.vendor_id := vendor_by_name(new.vendor_name);
  return new;
end $$;
create trigger training_batches_vendor before insert or update of vendor_name on nexus.training_batches
  for each row when (new.vendor_name is not null) execute function nexus.link_batch_vendor();
create function nexus.link_vendor_batches() returns trigger
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_name text; v_vendor uuid;
begin
  if tg_table_name = 'vendors' then v_name := new.name; v_vendor := new.id;
  else v_name := new.alias; v_vendor := new.vendor_id; end if;
  update training_batches set vendor_id = v_vendor
  where vendor_id is null and lower(trim(vendor_name)) = lower(trim(v_name));
  return new;
end $$;
create trigger vendors_link after insert or update of name on nexus.vendors
  for each row execute function nexus.link_vendor_batches();
create trigger vendor_aliases_link after insert on nexus.vendor_aliases
  for each row execute function nexus.link_vendor_batches();
revoke execute on function nexus.vendor_by_name(text), nexus.link_batch_vendor(),
  nexus.link_vendor_batches() from public;

create unique index commercial_records_batch_key on nexus.commercial_records (batch_id);
drop index nexus.commercial_records_batch_idx;

-- Which report column a status counts in. Null means it is listed separately and not counted.
alter table nexus.training_statuses add column report_column text
  check (report_column in ('completed', 'ongoing', 'scheduled', 'wip', 'cancelled'));
update nexus.training_statuses set report_column = key
  where key in ('completed', 'ongoing', 'scheduled', 'wip', 'cancelled');

alter table nexus.reporting_sources add column left_out_sheets text[] not null default '{}';
insert into nexus.reporting_sources (report_type, workbook_id)
  select t, w.id from nexus.master_workbooks w, unnest(array['monthly', 'annual']) t
  where w.kind = 'requirement_status';

-- People who make reports need the settings behind them, without access to the workbooks.
create function nexus.reads_reports() returns boolean
language sql stable set search_path = nexus, pg_temp as $$
  select has_permission('training_reports', 'view') or has_permission('dashboard', 'view')
$$;
revoke execute on function nexus.reads_reports() from public;
grant execute on function nexus.reads_reports() to nexus_app;
create policy reporting_sources_reports on nexus.reporting_sources for select to nexus_app
  using ((select nexus.reads_reports()));
create policy status_mappings_reports on nexus.status_mappings for select to nexus_app
  using ((select nexus.reads_reports()));
create policy master_workbooks_reports on nexus.master_workbooks for select to nexus_app
  using ((select nexus.reads_reports()));

-- The version a report was made from, without opening the rest of the upload history.
create function nexus.active_workbook(p_kind text)
returns table (version_no int, file_name text, uploaded_at timestamptz)
language sql stable security definer set search_path = nexus, pg_temp as $$
  select v.version_no, v.file_name, v.created_at
  from workbook_versions v join master_workbooks w on w.id = v.workbook_id
  where w.kind = p_kind and v.is_active and (has_permission('training_reports', 'view')
    or has_permission('dashboard', 'view') or has_permission('master_data', 'view'))
$$;
-- Trainings that are gone from the newest file stay on record but no longer count.
create function nexus.trainings_gone_from_file() returns setof uuid
language sql stable security definer set search_path = nexus, pg_temp as $$
  select batch_id from source_records
  where missing_since_version is not null and batch_id is not null and can_read_training()
$$;
revoke execute on function nexus.active_workbook(text), nexus.trainings_gone_from_file() from public;
grant execute on function nexus.active_workbook(text), nexus.trainings_gone_from_file() to nexus_app;

-- What the person chose on the review page: records to add or leave out, and a slide note.
alter table nexus.report_runs add column choices jsonb not null default '{}';
alter table nexus.documents add column report_run_id uuid references nexus.report_runs (id);
create index documents_report_idx on nexus.documents (report_run_id);

alter table nexus.accounts add column logo_path text references nexus.stored_files (path);
drop policy stored_files_read on nexus.stored_files;
create policy stored_files_read on nexus.stored_files for select to nexus_app using (
  exists (select 1 from nexus.documents d where d.storage_path = path)
  or exists (select 1 from nexus.workbook_versions v where v.storage_path = path)
  or exists (select 1 from nexus.accounts a where a.logo_path = path));
create index accounts_logo_idx on nexus.accounts (logo_path);

-- The categories as the monthly presentation writes them. The workbooks spell them in several ways.
insert into nexus.training_categories (name, sort_order) values
  ('Demand Based', 1), ('CTaDel', 2), ('Mavericks', 3), ('OD', 4), ('Competency', 5), ('Masterclass', 6)
on conflict (lower(name)) do update set name = excluded.name, sort_order = excluded.sort_order;

-- Several spellings of one account. A joined spelling keeps its own trainings and is only shown
-- under the other name, so it can be separated again and a new import does not undo it.
alter table nexus.accounts add column merged_into uuid references nexus.accounts (id);
create index accounts_merged_idx on nexus.accounts (merged_into);
create function nexus.check_account_join() returns trigger
language plpgsql set search_path = nexus, pg_temp as $$
begin
  if new.merged_into = new.id
     or exists (select 1 from accounts where id = new.merged_into and merged_into is not null)
     or exists (select 1 from accounts where merged_into = new.id) then
    raise exception 'Join every spelling to one account directly';
  end if;
  return new;
end $$;
revoke execute on function nexus.check_account_join() from public;
create trigger accounts_join before insert or update of merged_into on nexus.accounts
  for each row when (new.merged_into is not null) execute function nexus.check_account_join();
create view nexus.account_names with (security_invoker = true) as
  select a.id, coalesce(p.id, a.id) as account_id, coalesce(p.name, a.name) as name
  from nexus.accounts a left join nexus.accounts p on p.id = a.merged_into;
grant select on nexus.account_names to nexus_app;

-- The same choices everywhere: the dashboard shows what the newest report of a period counted.
create function nexus.report_choices(p_year int) returns table (month int, choices jsonb)
language sql stable security definer set search_path = nexus, pg_temp as $$
  select distinct on (r.report_type, r.month) r.month, r.choices from report_runs r
  where r.year = p_year and r.status = 'ready' and reads_reports()
  order by r.report_type, r.month, r.created_at desc
$$;
revoke execute on function nexus.report_choices(int) from public;
grant execute on function nexus.report_choices(int) to nexus_app;
-- The Excel and the PowerPoint of one set of figures belong to one report.
alter table nexus.report_runs add column fingerprint text;
