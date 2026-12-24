import writeExcelFile from "write-excel-file/node";
import { auditActor, auditFilters, describeAudit, readAudit } from "@/lib/audit";
import { can, getCurrentUser } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { CONTENT_TYPES, download } from "@/lib/documents/store";
import { formatDateTime } from "@/lib/utils";

/** Enough for months of work. Narrow the dates to go further back. */
const MAX = 10_000;

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  if (!can(user, "administration", "view") || !can(user, "administration", "export"))
    return new Response("You do not have permission to export the audit log.", { status: 403 });
  const filters = auditFilters(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await withUser(user.id, async (tx) => {
    const found = await readAudit(tx, { ...filters, limit: MAX });
    await tx`select write_audit('audit_exported', 'audit_logs', null, ${tx.json({ rows: found.length })})`;
    return found;
  });
  // Every value is written as text, so nothing in a name can run as a formula.
  const sheet = [
    ["When (India time)", "Who", "What"].map((value) => ({
      value,
      fontWeight: "bold" as const,
      backgroundColor: "#1E2A5E",
      textColor: "#FFFFFF",
    })),
    ...rows.map((r) =>
      [formatDateTime(r.occurred_at), auditActor(r), describeAudit(r)].map((value) => ({
        value: value.slice(0, 32_000),
        type: String,
      })),
    ),
    ...(rows.length === MAX
      ? [[{ value: `Only the newest ${MAX} entries are here. Choose dates for older ones.` }]]
      : []),
  ];
  const file = await writeExcelFile(sheet, {
    sheet: "Audit log",
    stickyRowsCount: 1,
    columns: [24, 36, 100].map((width) => ({ width })),
  }).toBuffer();
  return download(`CTaDel_Audit_Log_${today()}.xlsx`, CONTENT_TYPES.xlsx, file);
}
