import { validDay } from "./dates";
import type { Tx } from "./db";

export type AuditEntry = {
  id: string;
  occurred_at: Date;
  actor_email: string | null;
  /** The user a change was made to, when the entry is about a user. */
  subject: string | null;
  /** The name of the record, when it has one. */
  label?: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown>;
};

/** What the log can be narrowed to. Entries match by the kind of record they are about. */
export const AUDIT_AREAS: Record<string, { label: string; entities: string[] }> = {
  access: {
    label: "Sign-ins, users and permissions",
    entities: [
      "session",
      "profiles",
      "user_permissions",
      "role_permissions",
      "app_settings",
      "audit_logs",
    ],
  },
  vendors: {
    label: "Vendors and trainers",
    entities: [
      "vendors",
      "vendor_contacts",
      "vendor_aliases",
      "vendor_trainers",
      "vendor_quotations",
      "trainers",
    ],
  },
  enquiries: {
    label: "Requirements and enquiries",
    entities: ["training_requirements", "vendor_enquiries", "enquiry_recipients"],
  },
  documents: {
    label: "Evaluations, feedback, reports and documents",
    entities: [
      "trainer_evaluations",
      "training_feedback",
      "training_reports",
      "trainer_evaluation",
      "feedback_responses",
      "report_runs",
      "documents",
    ],
  },
  master_data: {
    label: "Workbooks and accounts",
    entities: [
      "workbook_versions",
      "import_runs",
      "training_batches",
      "commercial_records",
      "accounts",
      "account_aliases",
      "reporting_sources",
      "training_statuses",
      "status_mappings",
    ],
  },
  integrations: {
    label: "AI provider",
    entities: [
      "integrations",
      "integration_credentials",
      "storage_locations",
      "workbook_sources",
      "forms_connections",
      "assistant",
    ],
  },
};

export type AuditFilters = { q?: string; area?: string; from?: string; to?: string };

/** Reads the filters from the address. Anything that is not a real value is left out. */
export function auditFilters(params: Record<string, string | string[] | undefined>) {
  const get = (name: string) => {
    const v = params[name];
    return typeof v === "string" ? v.trim().slice(0, 100) : "";
  };
  return {
    q: get("q"),
    area: Object.hasOwn(AUDIT_AREAS, get("area")) ? get("area") : "",
    from: validDay(get("from")),
    to: validDay(get("to")),
  };
}

/** Newest first. Row-level security limits the log to people who can view administration. */
export function readAudit(
  tx: Tx,
  {
    q = "",
    area = "",
    from = "",
    to = "",
    before = null as string | null,
    limit = 50,
  }: AuditFilters & { before?: string | null; limit?: number } = {},
) {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return tx<AuditEntry[]>`
    select l.id::text, l.occurred_at, l.actor_email, l.action, l.entity, l.entity_id, l.details,
           p.email as subject, audit_label(l.entity, l.entity_id) as label
    from audit_logs l
    left join profiles p on p.id::text = l.entity_id or p.id::text = l.details ->> 'user_id'
    where (${before}::bigint is null or l.id < ${before}::bigint)
      and (${area} = '' or l.entity = any(${AUDIT_AREAS[area]?.entities ?? []}))
      and (${from} = '' or l.occurred_at >= (nullif(${from}, '')::date)::timestamp at time zone 'Asia/Kolkata')
      and (${to} = '' or l.occurred_at < (nullif(${to}, '')::date + 1)::timestamp at time zone 'Asia/Kolkata')
      and (${q} = '' or l.actor_email ilike ${like} or l.action ilike ${like}
           or l.entity ilike ${like} or l.details::text ilike ${like} or p.email ilike ${like}
           or l.entity_id in (select audit_matches(${like})))
    order by l.id desc limit ${limit}`;
}

/** Who did it. A failed sign-in has no user, so it shows the email that was typed. */
export const auditActor = (e: AuditEntry) =>
  e.action === "login_failed" ? show(e.details.email) : (e.actor_email ?? "System");

const SENTENCES: Record<string, string> = {
  login: "signed in",
  password_changed: "changed their password",
  ai_extraction: "read a requirement with AI",
  assistant_question: "asked the AI assistant",
  audit_exported: "exported the audit log",
  ai_connected: "connected the AI provider",
  ai_disconnected: "disconnected the AI provider",
  enquiry_marked_sent: "marked a vendor email as sent",
  enquiry_sent_undone: "changed a sent vendor email back to a draft",
  ai_comments: "tidied participant comments with AI",
  workbook_imported: "imported a training workbook",
  report_source_changed: "changed the source of the training reports",
  report_statuses_changed: "changed how statuses count in reports",
  microsoft_app_saved: "saved the Microsoft app registration",
  microsoft_app_removed: "removed the Microsoft app registration",
  microsoft_connected: "connected a Microsoft account",
  microsoft_disconnected: "disconnected a Microsoft account",
  microsoft_upload: "uploaded a file to Microsoft",
  microsoft_download: "downloaded a file from Microsoft",
  daily_sync_on: "turned on the daily synchronization",
  daily_sync_off: "turned off the daily synchronization",
  responses_linked: "linked feedback responses to a training",
  vendor_import: "imported vendors from Excel",
  vendor_export: "exported the vendor list",
  login_failed: "could not sign in",
};
const VERBS: Record<string, string> = { insert: "added", update: "changed", delete: "removed" };
const ENTITIES: Record<string, string> = {
  profiles: "user",
  user_permissions: "permission exception",
  role_permissions: "role permission",
};

const singular = (s: string) =>
  s
    .replace(/ies$/, "y")
    .replace(/(ch|us|ss|x)es$/, "$1")
    .replace(/([^su])s$/, "$1");
const show = (v: unknown) => (v === null || v === undefined ? "blank" : String(v));

/** One readable line for an audit entry, without the actor. */
export function describeAudit({ action, entity, details, subject, label }: AuditEntry): string {
  if (action === "file_downloaded") return `downloaded ${label ?? "a file"}`;
  if (action === "file_made") return `made ${show(details.name)}`;
  if (action === "workbook_imported" && label && "new" in details)
    return `imported ${label}: ${details.new} new, ${details.changed} changed, ${details.missing} missing`;
  if (action === "password_reset") return `reset the password of ${show(subject)}`;
  if (SENTENCES[action]) return SENTENCES[action] + (label ? `: ${label}` : "");
  const what = ENTITIES[entity] ?? singular(entity.replaceAll("_", " "));
  const verb = VERBS[action] ?? action;
  if (entity === "profiles" && action === "insert")
    return `added user ${show(details.email)} as ${show(details.role_key)}`;
  if (entity.endsWith("_permissions") && details.module && typeof details.module === "string") {
    const who = details.role_key ?? subject;
    const kind = details.granted === undefined ? "" : details.granted ? " (allow)" : " (deny)";
    return `${verb} ${what} ${details.module}.${show(details.action)}${kind} for ${show(who)}`;
  }
  const changes = Object.entries(details).map(([key, value]) => {
    const name = key.replaceAll("_", " ");
    if (value && typeof value === "object" && "to" in value) {
      const v = value as { from: unknown; to: unknown };
      return `${name} from ${show(v.from)} to ${show(v.to)}`;
    }
    return name;
  });
  const named = label ?? (entity === "profiles" ? subject : null);
  const which = named ? ` ${named}` : "";
  return `${verb} ${what}${which}${changes.length ? `: ${changes.join(", ")}` : ""}`;
}
