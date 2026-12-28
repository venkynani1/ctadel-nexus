export type Cells = Record<string, string | number | boolean | null>;
export type WorkbookKind = "ctadel_metrics" | "requirement_status";
export const WORKBOOK_NAMES: Record<WorkbookKind, string> = {
  ctadel_metrics: "CTaDel Metrics",
  requirement_status: "Training Requirement Status",
};

export const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v);
