-- Comments of the feedback report. Until now they were typed for one download and forgotten. Typed
-- comments are now kept with their training, beside comments from the feedback automation's report.
-- Only adds tables and functions. To undo: database/rollback/20261229000003_feedback_comments.sql

create table nexus.feedback_typed_comments (
  batch_id uuid primary key references nexus.training_batches (id),
  comments text not null check (length(comments) <= 20000),
  version int not null default 1,
  updated_by uuid references nexus.profiles (id),
  updated_at timestamptz not null default now()
);

-- Which training a campaign belongs to. A person confirms it with the first import.
create table nexus.feedback_campaigns (
  campaign_id text primary key check (length(campaign_id) between 1 and 200),
  batch_id uuid not null references nexus.training_batches (id),
  linked_by uuid references nexus.profiles (id),
  linked_at timestamptz not null default now(),
  unique (campaign_id, batch_id)
);
create index feedback_campaigns_batch_idx on nexus.feedback_campaigns (batch_id);

create table nexus.feedback_comments (
  id uuid primary key default gen_random_uuid(),
  position bigint generated always as identity,
  batch_id uuid not null,
  campaign_id text not null,
  response_id text not null check (length(response_id) between 1 and 200),
  -- Word for word as in the report. Never changed.
  body text not null check (length(body) between 1 and 32767),
  submitted_at timestamptz not null,
  in_report boolean not null default true,
  imported_by uuid references nexus.profiles (id),
  imported_at timestamptz not null default now(),
  unique (campaign_id, response_id),
  -- A comment can never belong to another training than its campaign.
  foreign key (campaign_id, batch_id) references nexus.feedback_campaigns (campaign_id, batch_id)
);
create index feedback_comments_batch_idx on nexus.feedback_comments (batch_id, position);

-- Reading follows the module. There is no way to write except the functions below.
do $$
declare t text;
begin
  foreach t in array array['feedback_typed_comments', 'feedback_campaigns', 'feedback_comments'] loop
    execute format('alter table nexus.%I enable row level security', t);
    execute format('create policy %I on nexus.%I for select to nexus_app
      using ((select nexus.has_permission(''training_feedback'', ''view'')))', t || '_read', t);
    execute format('grant select on nexus.%I to nexus_app', t);
  end loop;
end $$;

-- The title of a training whose comments this person may change. The training stays as it is until
-- the transaction ends.
create function nexus.feedback_batch(p_batch uuid) returns text
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_title text;
begin
  if not has_permission('training_feedback', 'create') then
    raise exception 'You do not have permission to change the comments of a training' using errcode = '42501';
  end if;
  select b.course_title into v_title from training_batches b
   where b.id = p_batch and b.source = 'ctadel_metrics' and b.archived_at is null
     and b.id not in (select trainings_gone_from_file()) for share;
  if v_title is null then
    raise exception 'This training is no longer in the workbook' using errcode = 'P0001';
  end if;
  return v_title;
end $$;

-- p_version is what the person's page was loaded with, so nobody overwrites someone else's text.
create function nexus.save_typed_comments(p_batch uuid, p_comments text, p_version int) returns int
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_version int;
begin
  perform feedback_batch(p_batch);
  if length(p_comments) > 20000 then
    raise exception 'The comments are too long' using errcode = 'P0001';
  end if;
  if p_version = 0 then
    insert into feedback_typed_comments (batch_id, comments, updated_by)
      values (p_batch, p_comments, current_user_id()) on conflict do nothing returning version into v_version;
  else
    update feedback_typed_comments set comments = p_comments, version = version + 1,
           updated_by = current_user_id(), updated_at = now()
     where batch_id = p_batch and version = p_version returning version into v_version;
  end if;
  if v_version is null then
    raise exception 'Someone else changed the typed comments. Copy yours, then load the page again'
      using errcode = 'P0001';
  end if;
  perform write_audit('comments_saved', 'training_batches', p_batch::text, '{}');
  return v_version;
end $$;

/* Adds the chosen comments of one report: all of them or none. What is already there stays as it
   is, so the same report can be uploaded again, also by two people at once. */
create function nexus.import_comments(p_batch uuid, p_campaign text, p_training text, p_rows jsonb,
                                      p_confirmed boolean) returns json
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_title text := feedback_batch(p_batch); v_new boolean; v_linked uuid; v_counts jsonb; v_added int;
begin
  if lower(squash(p_training)) <> lower(squash(v_title)) then
    raise exception 'This report is for another training' using errcode = 'P0001';
  end if;
  begin
    if jsonb_array_length(p_rows) not between 1 and 5000 or (
         select count(distinct r.id) <> count(*) or bool_or(coalesce(btrim(r.id), '') <> r.id
                  or length(r.id) not between 1 and 200 or squash(r.body) = ''
                  or length(r.body) > 32767 or r.at is null)
         from jsonb_to_recordset(p_rows) r(id text, at timestamptz, body text)) then
      raise exception 'bad rows';
    end if;
  exception when others then
    raise exception 'These comments could not be read. Choose the file again' using errcode = 'P0001';
  end;

  -- A second import of this campaign waits here until the first is finished.
  insert into feedback_campaigns (campaign_id, batch_id, linked_by)
    values (p_campaign, p_batch, current_user_id()) on conflict (campaign_id) do nothing;
  v_new := found;
  select batch_id into v_linked from feedback_campaigns where campaign_id = p_campaign for update;
  if v_linked <> p_batch then
    raise exception 'This campaign is already linked to another batch' using errcode = 'P0001';
  end if;
  if v_new and not coalesce(p_confirmed, false) then
    raise exception 'Confirm that this report belongs to the batch' using errcode = 'P0001';
  end if;

  select jsonb_build_object('campaign', p_campaign, 'selected', count(*),
           'already', count(*) filter (where c.body = r.body),
           'conflicting', count(*) filter (where c.body <> r.body))
    into v_counts
    from jsonb_to_recordset(p_rows) r(id text, body text)
    left join feedback_comments c on c.campaign_id = p_campaign and c.response_id = r.id;
  insert into feedback_comments (batch_id, campaign_id, response_id, body, submitted_at, imported_by)
    select p_batch, p_campaign, r.id, r.body, r.at, current_user_id()
    from rows from (jsonb_to_recordset(p_rows) as (id text, at timestamptz, body text))
         with ordinality r(id, at, body, n) order by r.n
  on conflict (campaign_id, response_id) do nothing;
  get diagnostics v_added = row_count;
  v_counts := v_counts || jsonb_build_object('added', v_added);
  perform write_audit('comments_imported', 'training_batches', p_batch::text, v_counts);
  return v_counts;
end $$;

-- Leaves one imported comment out of the report, or puts it back.
create function nexus.show_comment(p_id uuid, p_shown boolean) returns void
language plpgsql security definer set search_path = nexus, pg_temp as $$
declare v_batch uuid;
begin
  select batch_id into v_batch from feedback_comments where id = p_id;
  perform feedback_batch(v_batch);
  update feedback_comments set in_report = p_shown where id = p_id and in_report <> p_shown;
  if found then
    perform write_audit(case when p_shown then 'comment_put_back' else 'comment_left_out' end,
                        'training_batches', v_batch::text, '{}');
  end if;
end $$;

revoke execute on function nexus.feedback_batch(uuid), nexus.save_typed_comments(uuid, text, int),
  nexus.import_comments(uuid, text, text, jsonb, boolean), nexus.show_comment(uuid, boolean) from public;
grant execute on function nexus.save_typed_comments(uuid, text, int),
  nexus.import_comments(uuid, text, text, jsonb, boolean), nexus.show_comment(uuid, boolean) to nexus_app;
