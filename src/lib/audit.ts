import type { Tx } from "./db";

export type AuditEntry = {
  id: string;
  occurred_at: Date;
  actor_email: string | null;
  /** The user a change was made to, when the entry is about a user. */
  subject: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown>;
};

/** Newest first. Row-level security limits the log to people who can view administration. */
export function readAudit(tx: Tx, { q = "", before = null as string | null, limit = 50 } = {}) {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return tx<AuditEntry[]>`
    select l.id::text, l.occurred_at, l.actor_email, l.action, l.entity, l.entity_id, l.details,
           p.email as subject
    from audit_logs l
    left join profiles p on p.id::text = l.entity_id or p.id::text = l.details ->> 'user_id'
    where (${before}::bigint is null or l.id < ${before}::bigint)
      and (${q} = '' or l.actor_email ilike ${like} or l.action ilike ${like}
           or l.entity ilike ${like} or l.details::text ilike ${like} or p.email ilike ${like})
    order by l.id desc limit ${limit}`;
}

/** Who did it. A failed sign-in has no user, so it shows the email that was typed. */
export const auditActor = (e: AuditEntry) =>
  e.action === "login_failed" ? show(e.details.email) : (e.actor_email ?? "System");

const SENTENCES: Record<string, string> = {
  login: "signed in",
  password_changed: "changed their password",
  ai_extraction: "read a requirement with AI",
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
export function describeAudit({ action, entity, details, subject }: AuditEntry): string {
  if (action === "password_reset") return `reset the password of ${show(subject)}`;
  if (SENTENCES[action]) return SENTENCES[action];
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
  const which = entity === "profiles" && subject ? ` ${subject}` : "";
  return `${verb} ${what}${which}${changes.length ? `: ${changes.join(", ")}` : ""}`;
}
