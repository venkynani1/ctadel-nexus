import { auditFilters, AUDIT_AREAS } from "../lib/audit";
import { today } from "../lib/dates";
import { listParams, PAGE } from "../lib/paging";
import { list, one, sql, value, type Need, type Sql } from "./db";
import packed from "./generated/templates.json";

/** What each page needs: the permission, and the queries behind it. All of them run under the
 * reader's own access (row-level security), in one transaction. */
type Page = { need: Need; queries: (q: URLSearchParams) => Record<string, Sql> };

export class NotFound extends Error {}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const id = (q: URLSearchParams, name = "id") => {
  const v = q.get(name) ?? "";
  if (!UUID.test(v)) throw new NotFound();
  return v;
};
const none = () => ({});
const params = (q: URLSearchParams) => listParams(Object.fromEntries(q));
export const readYear = (q: URLSearchParams) => {
  const asked = Number(q.get("year"));
  return Number.isInteger(asked) && asked >= 2000 && asked <= 2100
    ? asked
    : Number(today().slice(0, 4));
};

const openAccounts = sql`select name from accounts
  where archived_at is null and merged_into is null order by lower(name)`;
const statuses = sql`select key, label, report_column from training_statuses order by sort_order`;
const aiStatus = value(sql`select nexus.ai_status()`);

/** Trainings of the CTaDel Metrics workbook that have at least one rating, newest first. */
export const ratedTrainings = ({
  id = null as string | null,
  like = "%%",
  limit = 1,
  offset = 0,
}) => sql`
  select b.id, b.course_title, b.trainer_name, b.start_date::text, b.end_date::text,
         b.nominated as participants, b.feedback_admin::float as score_admin,
         b.feedback_material::float as score_material, b.feedback_trainer::float as score_trainer,
         b.overall_rating::float as score_overall, a.name as account
  from training_batches b left join account_names a on a.id = b.account_id
  where b.source = 'ctadel_metrics' and b.archived_at is null
    and coalesce(b.overall_rating, b.feedback_admin, b.feedback_material, b.feedback_trainer) is not null
    and b.id not in (select trainings_gone_from_file())
    and (${id}::uuid is null or b.id = ${id}::uuid)
    and (${like}::text = '%%' or b.course_title ilike ${like} or b.trainer_name ilike ${like} or a.name ilike ${like})
  order by b.start_date desc nulls last, b.course_title, b.id limit ${limit}::int offset ${offset}::int`;

export const attendanceSummaries = ({
  like = "%",
  id = null as string | null,
  limit = 1000,
  offset = 0,
}) => sql`
  select s.id, s.title, s.source_row as row, s.first_date::text as first, s.last_date::text as last,
         s.batch_id, a.name as account, b.nominated, b.attended,
         p.people, p.met, n.sessions, m.present
  from attendance_sheets s
  left join training_batches b on b.id = s.batch_id left join account_names a on a.id = b.account_id
  cross join lateral (select count(*)::int as people, count(*) filter (where met_minimum)::int as met
                      from attendance_people where sheet_id = s.id) p
  cross join lateral (select count(*)::int as sessions from training_sessions where sheet_id = s.id) n
  cross join lateral (
    select round(100.0 * count(*) filter (where r.is_present) / nullif(count(*), 0), 1)::float as present
    from training_sessions t join attendance_records r on r.session_id = t.id
    where t.sheet_id = s.id) m
  where s.is_current and (${id}::uuid is null or s.id = ${id}::uuid)
    and (s.title ilike ${like} or a.name ilike ${like})
  order by s.first_date desc, s.source_row desc limit ${limit}::int offset ${offset}::int`;

/** Newest first. Row-level security limits the log to people who can view administration. */
export function readAudit(q: URLSearchParams, limit: number) {
  const { q: text, area, from, to } = auditFilters(Object.fromEntries(q));
  const asked = q.get("before") ?? "";
  const before = /^\d{1,18}$/.test(asked) ? asked : null;
  const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`
    select l.id::text, l.occurred_at, l.actor_email, l.action, l.entity, l.entity_id, l.details,
           p.email as subject, audit_label(l.entity, l.entity_id) as label
    from audit_logs l
    left join profiles p on p.id::text = l.entity_id or p.id::text = l.details ->> 'user_id'
    where (${before}::bigint is null or l.id < ${before}::bigint)
      and (${area}::text = '' or l.entity = any(${AUDIT_AREAS[area]?.entities ?? []}::text[]))
      and (${from}::text = '' or l.occurred_at >= (nullif(${from}::text, '')::date)::timestamp at time zone 'Asia/Kolkata')
      and (${to}::text = '' or l.occurred_at < (nullif(${to}::text, '')::date + 1)::timestamp at time zone 'Asia/Kolkata')
      and (${text}::text = '' or l.actor_email ilike ${like} or l.action ilike ${like}
           or l.entity ilike ${like} or l.details::text ilike ${like} or p.email ilike ${like}
           or l.entity_id in (select audit_matches(${like})))
    order by l.id desc limit ${limit}::int`;
}

const deckLogos = Object.keys(packed.logos);
/** An uploaded logo comes first, then the one from the presentations, under any joined spelling. */
export const accountLogos = sql`
  select distinct on (n.account_id) n.account_id as id, n.name, a.logo_path as path,
         case when a.logo_path is null then lower(a.name) end as deck
  from account_names n join accounts a on a.id = n.id
  where a.logo_path is not null or lower(a.name) = any(${deckLogos}::text[])
  order by n.account_id, (a.logo_path is null), (a.id <> n.account_id)`;

/** Only what the preview shows: every other cell stays in the database. */
const NEW_COLUMNS = [
  "Course_Title",
  "Training Name",
  "Account Name/ Source_Request",
  "Unit/Account",
  "Location",
  "Trainer Name",
  "Trainer",
  "Course_Start_Date",
  "Start Date",
  "Course_End_Date",
  "End Date",
  "Status",
];
const cells = (which: "before" | "after") => {
  const [mine, other] =
    which === "after"
      ? [sql`c.after_cells`, sql`c.before_cells`]
      : [sql`c.before_cells`, sql`c.after_cells`];
  return sql`(select jsonb_object_agg(e.key, e.value) from jsonb_each(${mine}) e
    where e.key = any(${NEW_COLUMNS}::text[])
       or (c.change_type = 'modified' and e.value is distinct from coalesce(${other} -> e.key, 'null')))`;
};

export const PAGES: Record<string, Page> = {
  me: { need: null, queries: none },
  dashboard: {
    need: null,
    queries: (q) => ({
      trend: list(sql`
        select extract(month from end_date)::int as month, round(avg(overall_rating), 2)::float as score
        from training_batches
        where (select has_permission('training_feedback', 'view') and has_permission('dashboard', 'view'))
          and archived_at is null and overall_rating is not null
          and end_date between make_date(${readYear(q)}::int, 1, 1) and make_date(${readYear(q)}::int, 12, 31)
          and id not in (select trainings_gone_from_file())
        group by 1`),
    }),
  },
  users: {
    need: ["administration.view"],
    queries: () => ({
      users: list(sql`
        select p.id, p.full_name, p.email, p.is_active, p.must_change_password, r.name as role_name,
               (select count(*)::int from user_permissions u where u.user_id = p.id) as exceptions
        from profiles p join roles r on r.key = p.role_key
        order by p.is_active desc, lower(p.full_name)`),
      roles: list(sql`select key, name, description from roles order by sort_order`),
    }),
  },
  user: {
    need: ["administration.view"],
    queries: (q) => ({
      user: one(sql`select * from profiles where id = ${id(q)}::uuid`),
      roles: list(sql`select key, name from roles order by sort_order`),
      overrides: list(
        sql`select module, action, granted from user_permissions where user_id = ${id(q)}::uuid`,
      ),
      roleGrants: list(sql`select g.module, g.action from role_permissions g
        join profiles p on p.role_key = g.role_key where p.id = ${id(q)}::uuid`),
      sessions: list(sql`select * from user_sessions(${id(q)}::uuid)`),
      activity: list(sql`
        select l.id::text, l.occurred_at, l.actor_email, l.action, l.entity, l.entity_id, l.details,
               p.email as subject, audit_label(l.entity, l.entity_id) as label
        from audit_logs l
        left join profiles p on p.id::text = l.entity_id or p.id::text = l.details ->> 'user_id'
        where l.actor_id = ${id(q)}::uuid or l.entity_id = ${id(q)}
           or (l.action = 'login_failed' and l.details ->> 'email' =
                 (select lower(email) from profiles where id = ${id(q)}::uuid))
        order by l.id desc limit 15`),
    }),
  },
  roles: {
    need: ["administration.view"],
    queries: () => ({
      roles: list(sql`select key, name, description from roles order by sort_order`),
      grants: list(sql`select role_key, module, action from role_permissions`),
    }),
  },
  audit: {
    need: ["administration.view"],
    queries: (q) => ({ rows: list(readAudit(q, 51)) }),
  },
  ai: { need: ["integrations.view"], queries: () => ({ ai: aiStatus }) },
  "master-data": {
    need: ["master_data.view"],
    queries: () => ({
      versions: list(sql`
        select v.id, v.version_no, v.file_name, v.status, v.is_active, v.created_at, w.kind,
               p.full_name as person
        from workbook_versions v join master_workbooks w on w.id = v.workbook_id
        left join profiles p on p.id = v.uploaded_by
        order by v.created_at desc limit 200`),
      missing: list(sql`
        select b.course_title, w.kind from source_records r join training_batches b on b.id = r.batch_id
        join master_workbooks w on w.id = r.workbook_id
        where r.missing_since_version is not null order by w.kind, lower(b.course_title) limit 200`),
    }),
  },
  version: {
    need: ["master_data.view"],
    queries: (q) => ({
      version: one(sql`
        select v.version_no, v.file_name, v.status, v.is_active, v.created_at, w.kind, r.summary, r.error
        from workbook_versions v join master_workbooks w on w.id = v.workbook_id
        left join import_runs r on r.version_id = v.id
        where v.id = ${id(q)}::uuid order by r.created_at desc`),
      changes: list(sql`
        select c.id, c.change_type, c.sheet_name, c.row_number, c.issues,
               ${cells("before")} as before_cells, ${cells("after")} as after_cells
        from import_changes c join import_runs r on r.id = c.import_run_id
        where r.version_id = ${id(q)}::uuid order by c.sheet_name, c.row_number nulls last limit 5000`),
    }),
  },
  accounts: {
    need: ["master_data.view"],
    queries: () => ({
      accounts: list(sql`
        select n.account_id as id, n.name, count(b.id)::int as trainings,
               coalesce(array_agg(distinct a.name) filter (where a.id <> n.account_id), '{}') as spellings
        from account_names n join accounts a on a.id = n.id and a.archived_at is null
        left join training_batches b on b.account_id = a.id and b.archived_at is null
        group by n.account_id, n.name order by lower(n.name)`),
      logos: list(sql`select id from (${accountLogos}) l`),
    }),
  },
  account: {
    need: ["master_data.view"],
    queries: (q) => ({
      account: one(sql`
        select a.id, a.name, a.merged_into, a.logo_path is not null as uploaded from accounts a
        where a.id = ${id(q)}::uuid`),
      spellings: list(
        sql`select id, name from accounts where merged_into = ${id(q)}::uuid order by lower(name)`,
      ),
      names: list(sql`select name from accounts where merged_into is null and archived_at is null
        and id <> ${id(q)}::uuid order by lower(name)`),
      trainings: list(sql`
        select b.id, b.course_title, b.start_date::text as start, b.end_date::text as end, b.source,
               b.source_status, a.name as spelling
        from training_batches b join account_names n on n.id = b.account_id
        join accounts a on a.id = b.account_id
        where n.account_id = ${id(q)}::uuid and b.archived_at is null
        order by b.start_date desc nulls last, b.course_title limit 100`),
      logo: one(
        sql`select id, md5(coalesce(path, '')) as version from (${accountLogos}) l where id = ${id(q)}::uuid`,
      ),
    }),
  },
  attendance: {
    need: ["attendance.view"],
    queries: (q) => {
      const { like, offset } = params(q);
      return { rows: list(attendanceSummaries({ like, limit: PAGE + 1, offset })) };
    },
  },
  "attendance-list": {
    need: ["attendance.view"],
    queries: (q) => ({
      list: one(attendanceSummaries({ id: id(q) })),
      sessions: list(sql`select id, session_date::text as day from training_sessions
        where sheet_id = ${id(q)}::uuid order by position`),
      people: list(sql`
        select p.id, p.employee_id, p.employee_name, p.source_status,
               coalesce(json_object_agg(r.session_id, r.source_value)
                        filter (where r.session_id is not null), '{}') as marks
        from attendance_people p left join attendance_records r on r.person_id = p.id
        where p.sheet_id = ${id(q)}::uuid group by p.id order by p.position`),
    }),
  },
  feedback: {
    need: ["training_feedback.view"],
    queries: (q) => {
      const { like, offset } = params(q);
      return { rows: list(ratedTrainings({ like, limit: PAGE + 1, offset })) };
    },
  },
  "feedback-one": {
    need: ["training_feedback.create"],
    queries: (q) => ({
      ai: aiStatus,
      training: one(ratedTrainings({ id: id(q) })),
      typed: one(
        sql`select comments, version from feedback_typed_comments where batch_id = ${id(q)}::uuid`,
      ),
      imported: list(sql`select id, body, in_report from feedback_comments
        where batch_id = ${id(q)}::uuid order by position`),
    }),
  },
  /** What is already saved from one campaign, to compare a report with before anything is sent. */
  "feedback-campaign": {
    need: ["training_feedback.create"],
    queries: (q) => {
      const campaign = q.get("campaign") ?? "";
      return {
        linked: one(sql`
          select b.id, b.course_title, a.name as account, b.start_date::text, b.end_date::text
          from feedback_campaigns c join training_batches b on b.id = c.batch_id
          left join account_names a on a.id = b.account_id where c.campaign_id = ${campaign}`),
        saved: list(sql`select response_id as id, body as text from feedback_comments
          where campaign_id = ${campaign} and batch_id = ${id(q)}::uuid`),
        same_title: value(sql`
          select count(*)::int from training_batches b join training_batches mine on mine.id = ${id(q)}::uuid
          where b.id <> mine.id and lower(squash(b.course_title)) = lower(squash(mine.course_title))
            and b.source = 'ctadel_metrics' and b.archived_at is null
            and b.id not in (select trainings_gone_from_file())`),
      };
    },
  },
  "feedback-new": { need: ["training_feedback.create"], queries: () => ({ ai: aiStatus }) },
  evaluation: { need: ["trainer_evaluation.view"], queries: none },
  reports: { need: ["training_reports.view"], queries: () => ({ ai: aiStatus }) },
  "report-settings": {
    need: ["master_data.manage"],
    queries: () => {
      const source = sql`(select w.kind from reporting_sources r join master_workbooks w
        on w.id = r.workbook_id where r.report_type = 'monthly')`;
      return {
        source: one(sql`select ${source} as kind, left_out_sheets from reporting_sources
          where report_type = 'monthly'`),
        sheets: list(sql`
          select source_sheet as name, count(*)::int as n from training_batches
          where source = ${source} and archived_at is null and source_sheet is not null
          group by 1 order by 1`),
        statuses: list(statuses),
        // Words the import did not recognise, with what they were matched to here.
        words: list(sql`
          select min(b.source_status) as word, count(*)::int as n, m.status_key
          from training_batches b left join status_mappings m on m.source_status = lower(b.source_status)
          where b.status_key is null and b.source_status is not null and b.source = ${source}
            and b.archived_at is null
          group by lower(b.source_status), m.status_key order by 1`),
      };
    },
  },
  enquiries: {
    need: ["vendor_enquiry.view"],
    queries: (q) => {
      const { q: text, like, offset } = params(q);
      return {
        rows: list(sql`
          select r.id, r.course_title, r.created_at, a.name as account, s.label as status
          from training_requirements r
          left join accounts a on a.id = r.account_id
          left join training_statuses s on s.key = r.status_key
          where r.archived_at is null and r.intake_source is not null
            and (${text}::text = '' or r.course_title ilike ${like} or a.name ilike ${like})
          order by r.created_at desc limit ${PAGE + 1}::int offset ${offset}::int`),
      };
    },
  },
  enquiry: {
    need: ["vendor_enquiry.view"],
    queries: (q) => ({
      r: one(sql`
        select r.*, r.tentative_start::text as start_date, r.tentative_end::text as end_date,
               a.name as account, s.label as status
        from training_requirements r left join accounts a on a.id = r.account_id
        left join training_statuses s on s.key = r.status_key where r.id = ${id(q)}::uuid`),
      accounts: list(openAccounts),
      statuses: list(statuses),
    }),
  },
  "enquiry-new": {
    need: ["vendor_enquiry.create"],
    queries: () => ({ accounts: list(openAccounts), ai: aiStatus }),
  },
};

/**
 * The rows behind the dashboard and every report. The browser works out the figures with one set of
 * rules, so the screen, Excel and PowerPoint always agree. `stamp` says whether anything changed.
 */
export const reportData = (stamp: string) => {
  const changed = sql`(select nexus.report_stamp()) is distinct from ${stamp}::text`;
  const kind = sql`(select w.kind from reporting_sources r join master_workbooks w
    on w.id = r.workbook_id where r.report_type = 'monthly')`;
  const full = sql`(select has_permission('training_reports', 'view'))`;
  return {
    stamp: value(sql`select to_json(nexus.report_stamp())`),
    source: one(sql`
      select w.kind, r.left_out_sheets as "leftOutSheets",
             (select json_build_object('no', v.version_no, 'file', v.file_name, 'uploadedAt', v.uploaded_at)
              from active_workbook(w.kind) v) as version,
             (select count(*)::int from training_batches where source = w.kind
                and id in (select trainings_gone_from_file())) as gone
      from reporting_sources r join master_workbooks w on w.id = r.workbook_id
      where r.report_type = 'monthly' and ${changed}`),
    // Lists instead of objects: the names would be most of the data. Same order as REPORT_FIELDS.
    rows: value(sql`
      select coalesce(json_agg(json_build_array(b.id, b.source_sheet, b.source_row, b.course_title, c.name,
               case when ${full} then b.sub_category end, a.name, b.location,
               case when ${full} then b.trainer_type end, b.trainer_name, b.vendor_name,
               case when ${full} then b.handled_by end, case when ${full} then b.remarks end,
               b.start_date, b.end_date, b.start_date_text, b.end_date_text, b.date_quality,
               b.received_month, b.received_text, b.source_status, s.report_column)
               order by b.source_sheet, b.source_row), '[]')
      from training_batches b
      left join account_names a on a.id = b.account_id
      left join training_categories c on c.id = b.category_id
      left join status_mappings m on m.source_status = lower(b.source_status)
      left join training_statuses s on s.key = coalesce(b.status_key, m.status_key)
      where ${changed} and b.source = ${kind} and b.archived_at is null
        and b.id not in (select trainings_gone_from_file())
        and not (coalesce(b.source_sheet, '') = any((select left_out_sheets from reporting_sources
                                                     where report_type = 'monthly')::text[]))`),
    checks: value(sql`select coalesce(json_object_agg(pair_key, same), '{}') from duplicate_checks
      where ${changed}`),
    years: value(sql`
      select coalesce(json_agg(distinct y), '[]') from training_batches b,
        generate_series(extract(year from b.start_date)::int, extract(year from b.end_date)::int) y
      where ${changed} and b.source = ${kind} and b.archived_at is null and b.date_quality = 'exact'`),
  };
};

/** Participants and feedback always come from the Metrics workbook, never from the reporting source. */
export const participation = (year: number) => sql`
  select extract(month from end_date)::int as month, count(*)::int as trainings,
         sum(nominated)::int as nominated, sum(attended)::int as attended,
         (sum(nominated) filter (where attended is not null))::int as "bothNominated",
         (sum(attended) filter (where nominated is not null))::int as "bothAttended",
         count(overall_rating)::int as rated, avg(feedback_admin)::float as admin,
         avg(feedback_material)::float as material, avg(feedback_trainer)::float as trainer,
         avg(overall_rating)::float as overall
  from training_batches
  where source = 'ctadel_metrics' and archived_at is null and date_quality = 'exact'
    and end_date between make_date(${year}::int, 1, 1) and make_date(${year}::int, 12, 31)
    and coalesce(status_key, '') <> 'cancelled' and id not in (select trainings_gone_from_file())
  group by grouping sets ((extract(month from end_date)), ())
  order by month nulls first`;
