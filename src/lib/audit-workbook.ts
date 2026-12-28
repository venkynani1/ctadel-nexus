import writeExcelFile from "write-excel-file/universal-single-thread";
import { AUDIT_ROWS, auditActor, describeAudit, type AuditEntry } from "./audit";
import { today } from "./dates";
import { formatDateTime } from "./utils";

/** The log as an Excel file. Every value is text, so nothing in a name can run as a formula. */
export async function auditWorkbook(rows: AuditEntry[]) {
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
    ...(rows.length === AUDIT_ROWS
      ? [
          [
            {
              value: `Only the newest ${AUDIT_ROWS} entries are here. Choose dates for older ones.`,
            },
          ],
        ]
      : []),
  ];
  const file = await writeExcelFile(sheet, {
    sheet: "Audit log",
    stickyRowsCount: 1,
    columns: [24, 36, 100].map((width) => ({ width })),
  }).toArrayBuffer();
  return {
    name: `CTaDel_Audit_Log_${today()}.xlsx`,
    data: new Uint8Array(file),
  };
}
