export type ReportComment = { row: number; id: string; at: string; text: string };
export type SkippedRow = { row: number; kind: "blank" | "excluded" | "conflicting"; why: string };
export type CommentReport = {
  campaign: string;
  training: string;
  generatedAt: string;
  /** In the order they were submitted. */
  comments: ReportComment[];
  skipped: SkippedRow[];
};

const key = (v: string) => v.replace(/\s+/g, " ").trim().toLowerCase();
/** Extra spaces and capitals do not matter. Punctuation and hyphens do. */
export const sameTitle = (a: string, b: string) => key(a) === key(b);

/** What is new, compared with the comments already saved from this campaign. */
export function compareWithSaved(
  report: Pick<CommentReport, "comments">,
  saved: { id: string; text: string }[],
) {
  const known = new Map(saved.map((s) => [s.id, s.text]));
  return {
    fresh: report.comments.filter((c) => !known.has(c.id)),
    already: report.comments.filter((c) => known.get(c.id) === c.text),
    changed: report.comments.flatMap((c) => {
      const before = known.get(c.id);
      return before !== undefined && before !== c.text ? [{ ...c, before }] : [];
    }),
  };
}
