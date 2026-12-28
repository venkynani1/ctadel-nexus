-- Workbooks are now read in the browser. The database keeps the original file, checks what the
-- browser read, works out by itself what changed, and saves everything in one transaction.

-- Pieces of an upload, so a large file never has to fit in one request and a lost piece can be sent
-- again. They are removed when the import opens, or after a day.
create table nexus.upload_parts (
  upload_id uuid not null,
  kind text not null check (kind in ('file', 'rows', 'attendance')),
  position int not null check (position between 0 and 99),
  data text not null check (length(data) between 1 and 1500000),
  created_by uuid not null references nexus.profiles (id),
  created_at timestamptz not null default now(),
  primary key (upload_id, kind, position)
);
create index upload_parts_owner_idx on nexus.upload_parts (created_by, created_at);

-- The rows of an open preview.
create table nexus.import_rows (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references nexus.workbook_versions (id),
  position int not null,
  sheet text not null check (length(sheet) between 1 and 100),
  row_number int not null check (row_number > 0),
  cells json not null check (json_typeof(cells) = 'object'),
  content_hash text not null,
  identity text not null check (length(identity) between 1 and 2000),
  match_key text not null,
  account text check (length(account) <= 500),
  category text check (length(category) <= 500),
  batch jsonb not null,
  cost jsonb,
  -- Set when the import is confirmed.
  change_type text,
  record_id uuid,
  batch_id uuid,
  unique (version_id, position)
);
create table nexus.import_attendance (
  version_id uuid not null references nexus.workbook_versions (id),
  position int not null,
  title text not null,
  source_row int not null,
  dates date[] not null check (cardinality(dates) between 1 and 500),
  people jsonb not null,
  content_hash text not null,
  primary key (version_id, position)
);

alter table nexus.upload_parts enable row level security;
alter table nexus.import_rows enable row level security;
alter table nexus.import_attendance enable row level security;
create policy upload_parts_own on nexus.upload_parts for all to nexus_app
  using (created_by = nexus.current_user_id())
  with check (created_by = nexus.current_user_id()
              and (select nexus.has_permission('master_data', 'manage')));
create policy import_rows_manage on nexus.import_rows for all to nexus_app
  using ((select nexus.has_permission('master_data', 'manage')))
  with check ((select nexus.has_permission('master_data', 'manage')));
create policy import_attendance_manage on nexus.import_attendance for all to nexus_app
  using ((select nexus.has_permission('master_data', 'manage')))
  with check ((select nexus.has_permission('master_data', 'manage')));
grant select, insert, update, delete on nexus.upload_parts, nexus.import_rows, nexus.import_attendance
  to nexus_app;

create function nexus.squash(p text) returns text language sql immutable as $$
  select btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))
$$;

-- The same fingerprint of a row as always: SHA-256 of its filled cells, in the order of the sheet.
create function nexus.cells_hash(p json) returns text language sql immutable as $$
  select encode(sha256(convert_to('[' || coalesce(string_agg(
    '[' || to_json(key)::text || ',' || value::text || ']', ',' order by n), '') || ']', 'UTF8')), 'hex')
  from json_each(p) with ordinality e(key, value, n) where json_typeof(value) <> 'null'
$$;

/* Compares an open preview with the records on file. The sheets have no IDs. A row is the same
   training when its title and start date match (on the Requirement sheets also the account or
   location), or when everything but the date matches exactly one record on each side: its start date
   was corrected. Rows that cannot be told apart are left out and reported. */
create function nexus.plan_import(p_version uuid)
returns table (change_type text, record_id uuid, row_id uuid, issues text[])
language sql stable set search_path = nexus, pg_temp as $$
  with r as (
    select i.id, i.sheet, i.row_number, i.position, i.content_hash,
           array(select jsonb_array_elements_text(i.batch -> 'source_notes')) as notes,
           i.sheet || '|' || i.match_key as exact_key, i.sheet || '|' || i.identity as open_key,
           count(*) over (partition by i.sheet, i.match_key) as same
    from import_rows i where i.version_id = p_version
  ), latest as (
    select distinct on (s.id) s.id, s.sheet_name, s.match_key,
           s.missing_since_version is not null as missing, v.content_hash
    from source_records s
    join source_record_versions v on v.source_record_id = s.id
    join workbook_versions w on w.id = v.version_id
    where s.workbook_id = (select workbook_id from workbook_versions where id = p_version)
    order by s.id, w.version_no desc
  ), k as (
    select l.*, sheet_name || '|' || match_key as exact_key,
           sheet_name || '|' || regexp_replace(match_key, '\|[^|]*$', '') as open_key,
           row_number() over (partition by sheet_name, match_key order by id) as n
    from latest l
  ), exact as (
    select r.id as row_id, k.id as record_id from r join k on k.exact_key = r.exact_key and k.n = 1
    where r.same = 1
  ), used as (
    select record_id from exact
    union select k.id from k where exists (select 1 from r where r.same > 1 and r.exact_key = k.exact_key)
  ), spare_rows as (
    select r.id, r.open_key, count(*) over (partition by r.open_key) as n from r
    where r.same = 1 and r.id not in (select row_id from exact)
  ), spare_records as (
    select k.id, k.open_key, count(*) over (partition by k.open_key) as n from k
    where k.id not in (select record_id from used)
  ), matched as (
    select row_id, record_id from exact
    union all select a.id, b.id from spare_rows a join spare_records b using (open_key)
              where a.n = 1 and b.n = 1
  )
  select case when m.row_id is null then 'new'
              when k.content_hash = r.content_hash and not k.missing then 'unchanged'
              else 'modified' end, m.record_id, r.id, r.notes
  from r left join matched m on m.row_id = r.id left join k on k.id = m.record_id where r.same = 1
  union all
  select 'ambiguous', null, r.id, array[format(
    'Rows %s on %s have the same title and start date. If they are one training, delete the extra row. If not, tell them apart, for example with a batch number in the title.',
    (select string_agg(x.row_number::text, ', ' order by x.position) from r x where x.exact_key = r.exact_key),
    r.sheet)]
  from r where r.same > 1
  union all
  select 'possible_deletion', k.id, null, '{}' from k
  where not k.missing and k.id not in (select record_id from used)
    and k.id not in (select record_id from matched)
$$;

create function nexus.plan_fingerprint(p_version uuid) returns text
language sql stable set search_path = nexus, pg_temp as $$
  select encode(sha256(convert_to(coalesce(string_agg(p.change_type || ':' || coalesce(p.record_id::text, '')
           || ':' || coalesce(r.content_hash, ''), E'\n'
           order by p.change_type, p.record_id, r.position), '')
         || coalesce((select id::text from workbook_versions where is_active and workbook_id =
                       (select workbook_id from workbook_versions where id = p_version)), ''), 'UTF8')), 'hex')
  from plan_import(p_version) p left join import_rows r on r.id = p.row_id
$$;

create function nexus.lock_imports() returns void language sql as $$
  select pg_advisory_xact_lock(hashtext('nexus.workbook_import'))
$$;

create function nexus.close_preview(p_version uuid) returns void
language sql set search_path = nexus, pg_temp as $$
  update workbook_versions set status = 'rejected' where id = p_version and status = 'preview';
  update import_runs set status = 'rolled_back', finished_at = now()
    where version_id = p_version and status = 'preview';
  delete from import_rows where version_id = p_version;
  delete from import_attendance where version_id = p_version;
$$;

/* Puts the pieces together, keeps the original file as a new version and compares it. Training
   records are not touched. p_from is an earlier version whose stored file is used again. */
create function nexus.open_import(p_upload uuid, p_kind text, p_name text, p_from uuid, p_parts jsonb,
                                  p_about jsonb) returns uuid
language plpgsql set search_path = nexus, pg_temp as $$
declare
  v_workbook uuid; v_version uuid; v_run uuid; v_path text; v_data bytea; v_hash text; v_name text;
  v_rows json; v_blocks json; v_n int; v_lists int; v_fresh int; v_kind text;
begin
  perform lock_imports();
  select id into v_workbook from master_workbooks where kind = p_kind;
  if v_workbook is null then raise exception 'Choose the workbook again' using errcode = 'P0001'; end if;
  for v_kind, v_n in select key, value::int from jsonb_each_text(p_parts) loop
    if (select count(*) from upload_parts where upload_id = p_upload and kind = v_kind
          and created_by = current_user_id() and position < v_n) <> v_n then
      raise exception 'Part of the file did not arrive. Choose the file again' using errcode = 'P0001';
    end if;
  end loop;

  if p_from is not null then
    select v.file_name, v.storage_path, f.data into v_name, v_path, v_data
      from workbook_versions v join stored_files f on f.path = v.storage_path
     where v.id = p_from and v.workbook_id = v_workbook;
  else
    v_name := right(regexp_replace(p_name, '[\\/[:cntrl:]]', '_', 'g'), 150);
    select string_agg(decode(data, 'base64'), ''::bytea order by position) into v_data
      from upload_parts where upload_id = p_upload and kind = 'file' and created_by = current_user_id();
  end if;
  if v_data is null or substring(v_data from 1 for 4) <> '\x504b0304'::bytea or v_name !~* '\.xlsx$' then
    raise exception 'Upload an Excel file (.xlsx)' using errcode = 'P0001';
  end if;
  if octet_length(v_data) > 4 * 1024 * 1024 then
    raise exception 'Files can be up to 4 MB' using errcode = 'P0001';
  end if;
  v_hash := encode(sha256(v_data), 'hex');
  if exists (select 1 from workbook_versions where workbook_id = v_workbook and is_active and sha256 = v_hash) then
    raise exception 'This is the same file as the active version. Nothing to import' using errcode = 'P0001';
  end if;

  perform close_preview(id) from workbook_versions where workbook_id = v_workbook and status = 'preview';
  if v_path is null then
    v_path := 'master_workbook/' || gen_random_uuid() || '/' || v_name;
    insert into stored_files (path, data) values (v_path, v_data);
  end if;
  insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status, uploaded_by)
    select v_workbook, coalesce(max(version_no), 0) + 1, v_name, v_path, v_hash, octet_length(v_data),
           'preview', current_user_id()
    from workbook_versions where workbook_id = v_workbook returning id into v_version;

  -- The match key and the fingerprint are worked out here, never taken from the browser.
  begin
    insert into import_rows (version_id, position, sheet, row_number, cells, content_hash, identity,
                             match_key, account, category, batch, cost)
      select v_version, row_number() over (order by p.position, x.n), x.r ->> 'sheet', (x.r ->> 'row')::int,
             x.r -> 'cells', cells_hash(x.r -> 'cells'), x.r ->> 'identity',
             (x.r ->> 'identity') || '|' || coalesce(x.r -> 'batch' ->> 'start_date', ''),
             x.r ->> 'account', x.r ->> 'category', (x.r -> 'batch')::jsonb,
             case when json_typeof(x.r -> 'cost') = 'object' then (x.r -> 'cost')::jsonb end
      from upload_parts p, json_array_elements(p.data::json) with ordinality x(r, n)
      where p.upload_id = p_upload and p.kind = 'rows' and p.created_by = current_user_id();
    insert into import_attendance (version_id, position, title, source_row, dates, people, content_hash)
      select v_version, row_number() over (order by p.position, x.n), x.b ->> 'title', (x.b ->> 'row')::int,
             array(select d::date from json_array_elements_text(x.b -> 'dates') with ordinality t(d, i) order by i),
             (x.b -> 'people')::jsonb,
             encode(sha256(convert_to('[' || to_json(x.b ->> 'title')::text || ',' || (x.b -> 'dates')::text
               || ',' || (x.b -> 'people')::text || ']', 'UTF8')), 'hex')
      from upload_parts p, json_array_elements(p.data::json) with ordinality x(b, n)
      where p.upload_id = p_upload and p.kind = 'attendance' and p.created_by = current_user_id();
    -- Reading every value as its own type finds anything the records could not hold, before the preview.
    perform t.* from import_rows i, jsonb_populate_record(null::training_batches, i.batch) t
      where i.version_id = v_version and (t.course_title is null
        or squash(t.course_title) = '' or t.date_quality is null
        or (t.date_quality = 'exact' and (t.start_date is null or t.end_date is null or t.end_date < t.start_date))
        or t.overall_rating not between 0 and 5 or t.nominated < 0 or t.attended < 0);
    if found then raise exception 'bad row'; end if;
  exception when others then
    raise exception 'This workbook could not be read. Choose the file again' using errcode = 'P0001';
  end;
  if exists (select 1 from import_rows where version_id = v_version and case p_kind
       when 'ctadel_metrics' then sheet <> 'Training Template'
       else sheet !~ '^20\d\d$' and sheet not in ('Demand Based', 'Masterclass') end) then
    raise exception 'This workbook holds sheets the app does not import' using errcode = 'P0001';
  end if;

  select count(*), count(*) filter (where not exists
           (select 1 from attendance_sheets s where s.content_hash = a.content_hash))
    into v_lists, v_fresh from import_attendance a where version_id = v_version;
  insert into import_runs (version_id, status, summary)
    select v_version, 'preview', jsonb_build_object(
      'new', count(*) filter (where change_type = 'new'),
      'modified', count(*) filter (where change_type = 'modified'),
      'unchanged', count(*) filter (where change_type = 'unchanged'),
      'possible_deletion', count(*) filter (where change_type = 'possible_deletion'),
      'ambiguous', count(*) filter (where change_type = 'ambiguous'),
      'base', (select id from workbook_versions where workbook_id = v_workbook and is_active),
      'fingerprint', plan_fingerprint(v_version),
      'untitled', coalesce(p_about -> 'untitled', '[]'), 'extra_columns', coalesce(p_about -> 'extraColumns', '[]'),
      'sheets', coalesce(p_about -> 'sheets', '[]'), 'notes', coalesce(p_about -> 'notes', '[]'))
      || case when p_kind <> 'ctadel_metrics' then '{}' else jsonb_build_object('attendance', case when v_lists = 0
           then 'This file has no attendance lists, so the current ones stay.'
           else format('%s attendance lists, %s new or changed.', v_lists,
                       case when v_fresh = 0 then 'none' else v_fresh::text end) end) end
    from plan_import(v_version) returning id into v_run;
  insert into import_changes (import_run_id, source_record_id, change_type, sheet_name, row_number,
                              before_cells, after_cells, issues)
    select v_run, p.record_id, p.change_type, coalesce(r.sheet, s.sheet_name), r.row_number,
           (select v.cells from source_record_versions v join workbook_versions w on w.id = v.version_id
            where v.source_record_id = p.record_id order by w.version_no desc limit 1),
           r.cells::jsonb, p.issues
    from plan_import(v_version) p left join import_rows r on r.id = p.row_id
    left join source_records s on s.id = p.record_id
    where p.change_type <> 'unchanged' or cardinality(p.issues) > 0;
  delete from upload_parts where upload_id = p_upload or created_at < now() - interval '1 day';
  return v_version;
end $$;

/* Applies an open preview. The comparison is made again first, so nothing is saved if the records
   changed after the person looked. Any failure leaves everything as it was. */
create function nexus.confirm_import(p_version uuid) returns void
language plpgsql set search_path = nexus, pg_temp as $$
declare v_workbook uuid; v_kind text; v_run uuid; v_print text; v_gone uuid[]; v_counts jsonb;
begin
  perform lock_imports();
  select v.workbook_id, w.kind, r.id, r.summary ->> 'fingerprint' into v_workbook, v_kind, v_run, v_print
    from workbook_versions v join master_workbooks w on w.id = v.workbook_id
    join import_runs r on r.version_id = v.id and r.status = 'preview'
   where v.id = p_version and v.status = 'preview';
  if v_run is null or not exists (select 1 from import_rows where version_id = p_version) then
    raise exception 'This preview is no longer open. Upload the workbook again' using errcode = 'P0001';
  end if;
  if plan_fingerprint(p_version) <> v_print then
    raise exception 'The records changed after this preview. Upload the workbook again' using errcode = 'P0001';
  end if;
  perform set_config('nexus.importing', 'on', true);

  select array_agg(record_id) filter (where change_type = 'possible_deletion'),
         jsonb_build_object('new', count(*) filter (where change_type = 'new'),
           'changed', count(*) filter (where change_type = 'modified'),
           'missing', count(*) filter (where change_type = 'possible_deletion'))
    into v_gone, v_counts from plan_import(p_version);
  update import_rows i set change_type = p.change_type,
         record_id = coalesce(p.record_id, gen_random_uuid()),
         batch_id = coalesce((select s.batch_id from source_records s where s.id = p.record_id), gen_random_uuid())
    from plan_import(p_version) p where p.row_id = i.id;

  insert into accounts (name)
    select distinct on (lower(account)) account from import_rows i
    where version_id = p_version and change_type <> 'ambiguous' and account is not null
      and not exists (select 1 from accounts a where lower(a.name) = lower(i.account))
      and not exists (select 1 from account_aliases a where lower(a.alias) = lower(i.account))
    order by lower(account), position desc on conflict do nothing;
  insert into training_categories (name)
    select distinct on (lower(category)) category from import_rows i
    where version_id = p_version and change_type <> 'ambiguous' and category is not null
      and not exists (select 1 from training_categories c where lower(c.name) = lower(i.category))
    order by lower(category), position desc on conflict do nothing;

  insert into training_batches as b (id, source, account_id, category_id, source_sheet, source_row,
      course_title, start_date, end_date, start_date_text, end_date_text, date_quality, source_status,
      status_key, source_notes, training_type, sub_category, unit, mode, location, region, trainer_type,
      trainer_name, vendor_name, received_month, received_text, remarks, start_time_text, end_time_text,
      duration_hours, handled_by, nominated, attended, sessions_planned, min_sessions, feedback_admin,
      feedback_material, feedback_trainer, overall_rating)
    select i.batch_id, v_kind,
      coalesce((select account_id from account_aliases where lower(alias) = lower(i.account)),
               (select id from accounts where lower(name) = lower(i.account))),
      (select id from training_categories where lower(name) = lower(i.category)), i.sheet, i.row_number,
      t.course_title, t.start_date, t.end_date, t.start_date_text, t.end_date_text, t.date_quality,
      t.source_status, t.status_key, coalesce(t.source_notes, '{}'), t.training_type, t.sub_category,
      t.unit, t.mode, t.location, t.region, t.trainer_type, t.trainer_name, t.vendor_name,
      t.received_month, t.received_text, t.remarks, t.start_time_text, t.end_time_text, t.duration_hours,
      t.handled_by, t.nominated, t.attended, t.sessions_planned, t.min_sessions, t.feedback_admin,
      t.feedback_material, t.feedback_trainer, t.overall_rating
    from import_rows i, jsonb_populate_record(null::training_batches, i.batch) t
    where i.version_id = p_version and i.change_type in ('new', 'modified')
  on conflict (id) do update set
      account_id = excluded.account_id, category_id = excluded.category_id,
      source_sheet = excluded.source_sheet, source_row = excluded.source_row,
      course_title = excluded.course_title, start_date = excluded.start_date, end_date = excluded.end_date,
      start_date_text = excluded.start_date_text, end_date_text = excluded.end_date_text,
      date_quality = excluded.date_quality, source_status = excluded.source_status,
      status_key = excluded.status_key, source_notes = excluded.source_notes,
      training_type = excluded.training_type, sub_category = excluded.sub_category, unit = excluded.unit,
      mode = excluded.mode, location = excluded.location, region = excluded.region,
      trainer_type = excluded.trainer_type, trainer_name = excluded.trainer_name,
      vendor_name = excluded.vendor_name, received_month = excluded.received_month,
      received_text = excluded.received_text, remarks = excluded.remarks,
      start_time_text = excluded.start_time_text, end_time_text = excluded.end_time_text,
      duration_hours = excluded.duration_hours, handled_by = excluded.handled_by,
      nominated = excluded.nominated, attended = excluded.attended,
      sessions_planned = excluded.sessions_planned, min_sessions = excluded.min_sessions,
      feedback_admin = excluded.feedback_admin, feedback_material = excluded.feedback_material,
      feedback_trainer = excluded.feedback_trainer, overall_rating = excluded.overall_rating;

  insert into source_records (id, workbook_id, sheet_name, match_key, batch_id)
    select record_id, v_workbook, sheet, match_key, batch_id from import_rows
    where version_id = p_version and change_type = 'new';
  update source_records s set match_key = i.match_key, missing_since_version = null
    from import_rows i where i.version_id = p_version and i.change_type = 'modified' and s.id = i.record_id;
  update source_records set missing_since_version = p_version where id = any(v_gone);
  insert into source_record_versions (source_record_id, version_id, row_number, cells, content_hash)
    select record_id, p_version, row_number, cells::jsonb, content_hash from import_rows
    where version_id = p_version and change_type <> 'ambiguous';
  insert into commercial_records (batch_id, cost_per_hour, total_cost, source_text, pr_number, po_number, grn_status)
    select i.batch_id, c.cost_per_hour, c.total_cost, c.source_text, c.pr_number, c.po_number, c.grn_status
    from import_rows i, jsonb_populate_record(null::commercial_records, i.cost) c
    where i.version_id = p_version and i.change_type <> 'ambiguous' and i.cost is not null
  on conflict (batch_id) do update set cost_per_hour = excluded.cost_per_hour,
      total_cost = excluded.total_cost, source_text = excluded.source_text,
      pr_number = excluded.pr_number, po_number = excluded.po_number, grn_status = excluded.grn_status
    where (commercial_records.cost_per_hour, commercial_records.total_cost, commercial_records.source_text,
           commercial_records.pr_number, commercial_records.po_number, commercial_records.grn_status)
      is distinct from (excluded.cost_per_hour, excluded.total_cost, excluded.source_text,
           excluded.pr_number, excluded.po_number, excluded.grn_status);
  -- Rows move when others are added above them, even when their own text is unchanged.
  update training_batches b set source_row = i.row_number from import_rows i
    where i.version_id = p_version and i.change_type <> 'ambiguous' and b.id = i.batch_id
      and b.source_row is distinct from i.row_number;
  update workbook_versions set is_active = false where workbook_id = v_workbook and is_active;
  update workbook_versions set is_active = true, status = 'applied' where id = p_version;

  if v_kind = 'ctadel_metrics' then perform save_attendance(p_version); end if;
  update import_runs set status = 'applied', confirmed_by = current_user_id(), finished_at = now() where id = v_run;
  perform write_audit('workbook_imported', 'workbook_versions', p_version::text, v_counts);
  delete from import_rows where version_id = p_version;
  delete from import_attendance where version_id = p_version;
end $$;

/* Makes the lists of this file the current ones. A list that was imported before is used again, so
   restoring an earlier workbook also restores its attendance. */
create function nexus.save_attendance(p_version uuid) returns void
language plpgsql set search_path = nexus, pg_temp as $$
begin
  if not exists (select 1 from import_attendance where version_id = p_version) then return; end if;
  update attendance_sheets set is_current = false where is_current;
  update attendance_sheets s set is_current = true, source_row = i.source_row
    from import_attendance i where i.version_id = p_version and i.content_hash = s.content_hash;
  with added as (
    insert into attendance_sheets (version_id, title, source_row, first_date, last_date, content_hash)
      select distinct on (content_hash) p_version, title, source_row, (select min(d) from unnest(dates) d),
             (select max(d) from unnest(dates) d), content_hash
      from import_attendance where version_id = p_version
      order by content_hash, position
    on conflict (content_hash) do nothing returning id, content_hash
  ), lists as (
    select distinct on (a.id) a.id, i.dates, i.people from added a
    join import_attendance i on i.version_id = p_version and i.content_hash = a.content_hash
    order by a.id, i.position
  ), sessions as (
    insert into training_sessions (sheet_id, position, session_date)
      select l.id, d.n - 1, d.day from lists l, unnest(l.dates) with ordinality d(day, n)
      returning id, sheet_id, position
  ), people as (
    insert into attendance_people (sheet_id, position, employee_id, employee_name, source_status, met_minimum)
      select l.id, p.n - 1, p.who ->> 'id', p.who ->> 'name', p.who ->> 'status',
             case lower(squash(p.who ->> 'status')) when 'yes' then true when 'no' then false end
      from lists l, jsonb_array_elements(l.people) with ordinality p(who, n)
      returning id, sheet_id, position
  )
  insert into attendance_records (session_id, person_id, source_value, is_present)
    select s.id, e.id, m.mark, case lower(squash(m.mark)) when 'present' then true
             when 'no show' then false when 'absent' then false end
    from lists l, jsonb_array_elements(l.people) with ordinality p(who, n),
         jsonb_array_elements_text(p.who -> 'marks') with ordinality m(mark, i), sessions s, people e
    where m.mark is not null and m.mark <> '' and s.sheet_id = l.id and s.position = m.i - 1
      and e.sheet_id = l.id and e.position = p.n - 1;
  -- A list belongs to a training only when nothing else in the workbook could be meant.
  update attendance_sheets s set batch_id = (
    select case when count(*) = 1 then min(b.id::text)::uuid end from training_batches b
    where b.source = 'ctadel_metrics' and b.archived_at is null
      and b.id not in (select trainings_gone_from_file())
      and lower(squash(b.course_title)) = lower(squash(s.title))
      and b.start_date <= s.last_date and b.end_date >= s.first_date)
  where s.is_current;
end $$;

-- Everything the figures are made from, in one number. It changes when any of it does, so a browser
-- that already holds the rows does not load them again.
create function nexus.report_stamp() returns text
language sql stable security definer set search_path = nexus, pg_temp as $$
  select case when can_read_training() then md5(concat_ws('|',
    (select concat(count(*), max(updated_at), count(archived_at)) from training_batches),
    (select concat(count(*), max(updated_at)) from accounts),
    (select concat(count(*), md5(string_agg(name, ',' order by id))) from training_categories),
    (select md5(string_agg(concat(key, report_column), ',' order by key)) from training_statuses),
    (select md5(string_agg(source_status || status_key, ',' order by source_status)) from status_mappings),
    (select concat(max(updated_at), string_agg(left_out_sheets::text, '')) from reporting_sources),
    (select count(missing_since_version) from source_records),
    (select max(created_at) from workbook_versions where is_active),
    (select concat(count(*), max(checked_at)) from duplicate_checks))) end
$$;

-- Shows an account, with every spelling joined to it, under another name.
create function nexus.show_account_as(p_id uuid, p_name text) returns uuid
language plpgsql set search_path = nexus, pg_temp as $$
declare v_typed record; v_other uuid; v_all uuid[];
begin
  perform lock_imports();
  if not exists (select 1 from accounts where id = p_id) then
    raise exception 'This account is gone' using errcode = 'P0001';
  end if;
  insert into accounts (name) values (p_name) on conflict do nothing;
  select id, merged_into into v_typed from accounts where lower(name) = lower(p_name);
  if v_typed.id = p_id then
    update accounts set name = p_name where id = p_id and name <> p_name;
    return p_id;
  end if;
  -- One of this account's own spellings takes over; a spelling of another account leads there.
  v_other := case when v_typed.merged_into is not null and v_typed.merged_into <> p_id
                  then v_typed.merged_into else v_typed.id end;
  select array_agg(id) || p_id into v_all from accounts where merged_into = p_id;
  update accounts set merged_into = null where merged_into = p_id;
  update accounts set merged_into = v_other where id = any(coalesce(v_all, array[p_id])) and id <> v_other;
  return v_other;
end $$;

-- The account a requirement names. A new name is added.
create function nexus.account_named(p_name text) returns uuid
language plpgsql set search_path = nexus, pg_temp as $$
declare v_id uuid;
begin
  if p_name is null then return null; end if;
  for i in 1..2 loop
    select id into v_id from (select id, 1 as n from accounts where lower(name) = lower(p_name)
      union all select account_id, 2 from account_aliases where lower(alias) = lower(p_name)) x order by n limit 1;
    exit when v_id is not null;
    insert into accounts (name) values (p_name) on conflict do nothing;
  end loop;
  return v_id;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'nexus' and p.proname in ('squash', 'cells_hash', 'plan_import', 'plan_fingerprint',
      'lock_imports', 'close_preview', 'open_import', 'confirm_import', 'save_attendance', 'report_stamp',
      'show_account_as', 'account_named') loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to nexus_app', f);
  end loop;
end $$;
