import type { AuditEntry } from "@/lib/audit";
import type { FeedbackFields } from "@/lib/feedback";
import type { Format } from "@/lib/reports/make";
import type { Participation, ReportData, ReportPayload } from "@/lib/reports/source";
import type { Period } from "@/lib/reports/figures";

/**
 * Everything that takes real processor time. The server never does any of it. Each part loads its
 * packages only when it is used first.
 */
async function template(name: string): Promise<Uint8Array> {
  const response = await fetch(`/api/template?name=${encodeURIComponent(name)}`);
  if (response.ok) return new Uint8Array(await response.arrayBuffer());
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw Object.assign(new Error(error ?? "The file could not be made. Try again."), {
    kind: "shown",
  });
}
const withTemplates = async () => (await import("@/lib/templates")).templatesFrom(template);

export const heavy = {
  /** The slow part of a password check, with the settings the server gives. */
  async passwordKey(password: string, kdf: string): Promise<string> {
    const { deriveKey } = await import("./password-key");
    return deriveKey(password, kdf);
  },
  async passwordHash(password: string): Promise<string> {
    const { hashPassword } = await import("./password-key");
    return hashPassword(password);
  },
  async readWorkbook(data: Uint8Array) {
    const { parseWorkbook } = await import("@/lib/workbook-import");
    return parseWorkbook(data);
  },
  async readCommentReport(data: Uint8Array) {
    const { readCommentReport } = await import("@/lib/comment-report");
    return readCommentReport(data);
  },
  async readSource(data: Uint8Array, name: string) {
    const { readSource } = await import("@/lib/source-file");
    return readSource(data, name);
  },
  async readReport(payload: ReportPayload) {
    const { readReportData } = await import("@/lib/reports/source");
    return readReportData(payload);
  },
  async makeReport(
    data: Pick<ReportData, "rows" | "source">,
    period: Period,
    format: Format,
    today: string,
    participation: Participation[] | undefined,
    logos: { name: string; data: Uint8Array }[],
  ) {
    await withTemplates();
    const { makeReport } = await import("@/lib/reports/make");
    const { readLogo } = await import("@/lib/reports/logo");
    return makeReport(data, period, format, today, {
      participation,
      logos: async () =>
        new Map(
          logos.flatMap((l) => {
            const logo = readLogo(l.data);
            return logo ? [[l.name.toLowerCase(), logo] as const] : [];
          }),
        ),
    });
  },
  async makeFeedback(
    form: Record<string, unknown>,
    training: FeedbackFields | null,
    imported: string[],
  ) {
    await withTemplates();
    const { makeFeedback } = await import("@/lib/documents/make-feedback");
    return makeFeedback(form, training, imported);
  },
  async makeEvaluation(form: Record<string, unknown>) {
    await withTemplates();
    const { readEvaluation } = await import("@/lib/evaluation");
    const { DocumentError } = await import("@/lib/documents/error");
    const { evaluationDocx } = await import("@/lib/documents/evaluation");
    const read = readEvaluation(form);
    if ("error" in read) throw new DocumentError(read.error);
    return evaluationDocx(read.data);
  },
  async auditWorkbook(rows: AuditEntry[]) {
    const { auditWorkbook } = await import("@/lib/audit-workbook");
    return auditWorkbook(rows);
  },
};
