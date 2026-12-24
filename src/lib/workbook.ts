import "server-only";
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { readSheet } from "read-excel-file/node";
import type { AttendanceBlock } from "./attendance-sheet";
import { FileError, zipEntries } from "./source-file";

export type Cells = Record<string, string | number | boolean | null>;
export type WorkbookKind = "ctadel_metrics" | "requirement_status";
export const WORKBOOK_NAMES: Record<WorkbookKind, string> = {
  ctadel_metrics: "CTaDel Metrics",
  requirement_status: "Training Requirement Status",
};

type Text = string | null;
type Num = number | null;
export type BatchValues = {
  course_title: string;
  start_date: Text;
  end_date: Text;
  start_date_text: Text;
  end_date_text: Text;
  date_quality: "exact" | "month_only" | "missing" | "suspect";
  source_status: Text;
  status_key: Text;
  source_notes: string[];
  training_type?: Text;
  sub_category?: Text;
  unit?: Text;
  mode?: Text;
  location?: Text;
  region?: Text;
  trainer_type?: Text;
  trainer_name?: Text;
  vendor_name?: Text;
  received_month?: Text;
  received_text?: Text;
  remarks?: Text;
  start_time_text?: Text;
  end_time_text?: Text;
  duration_hours?: Num;
  handled_by?: Text;
  nominated?: Num;
  attended?: Num;
  sessions_planned?: Num;
  min_sessions?: Num;
  feedback_admin?: Num;
  feedback_material?: Num;
  feedback_trainer?: Num;
  overall_rating?: Num;
};

export type Cost = {
  cost_per_hour: Num;
  total_cost: Num;
  source_text: Text;
  pr_number: Text;
  po_number: Text;
  grn_status: Text;
};

export type ImportRow = {
  sheet: string;
  /** Where the row is in this file only. Never used to recognise a record. */
  row: number;
  cells: Cells;
  hash: string;
  title: string;
  /** What names the training apart from its start date. */
  identity: string;
  account: Text;
  category: Text;
  batch: BatchValues;
  cost: Cost | null;
};

export type ParsedWorkbook = {
  kind: WorkbookKind;
  sheets: string[];
  rows: ImportRow[];
  untitled: { sheet: string; row: number }[];
  extraColumns: string[];
  /** What was seen in the file but not imported, in words. */
  notes: string[];
  /** Only in the Metrics workbook. */
  attendance?: AttendanceBlock[];
};

export const squash = (v: unknown) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
export const norm = (v: unknown) => squash(v).toLowerCase();
export const headerKey = (v: unknown) => norm(v).replace(/\s/g, "");
export const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v);
export const days = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / 86_400_000;

/** Spelling variants of one status. Anything else stays as written, without a group. */
const STATUSES: Record<string, string> = {
  completed: "completed",
  ongoing: "ongoing",
  scheduled: "scheduled",
  wip: "wip",
  cancelled: "cancelled",
  canceled: "cancelled",
  onhold: "on_hold",
  closed: "closed",
};
export const statusKey = (value: string | null) =>
  STATUSES[(value ?? "").toLowerCase().replace(/[\s-]/g, "")] ?? null;

/** Dates become YYYY-MM-DD, and a time of day becomes HH:MM. Other values stay as they are. */
const plain = (v: unknown): string | number | boolean | null => {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date)
    return v.getUTCFullYear() < 1901 ? v.toISOString().slice(11, 16) : v.toISOString().slice(0, 10);
  if (typeof v === "number" || typeof v === "boolean") return v;
  return String(v);
};

/** The sheet names, read without opening the sheets. Some hidden sheets claim a million rows. */
export function sheetNames(data: Buffer): string[] {
  if (!zipEntries(data).includes("xl/workbook.xml"))
    throw new FileError("Upload an Excel file (.xlsx).");
  const xml = strFromU8(
    unzipSync(data, { filter: (f) => f.name === "xl/workbook.xml" })["xl/workbook.xml"],
  );
  const entity: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return [...xml.matchAll(/<(?:\w+:)?sheet\s[^>]*?\bname="([^"]*)"/g)].map((m) =>
    m[1].replace(/&(\w+);/g, (all, name: string) => entity[name] ?? all),
  );
}

export type Reader = (header: string) => string | number | boolean | null;

/** Reads one sheet by its header names. Every wanted column must be there. */
export async function readTable(data: Buffer, sheet: string, headers: readonly string[]) {
  let grid: unknown[][];
  try {
    grid = (await readSheet(data, sheet)) as unknown[][];
  } catch {
    throw new FileError(`The "${sheet}" sheet could not be read.`);
  }
  const counts = new Map<string, number>();
  const found = (grid[0] ?? []).map((h) => {
    const name = squash(h);
    if (!name) return null;
    const n = (counts.get(headerKey(h)) ?? 0) + 1;
    counts.set(headerKey(h), n);
    return n > 1 ? `${name} (${n})` : name;
  });
  const at = new Map(found.flatMap((h, i) => (h ? [[headerKey(h), i] as const] : [])));
  const missing = headers.filter((h) => !at.has(headerKey(h)));
  if (missing.length)
    throw new FileError(`The "${sheet}" sheet is missing columns: ${missing.join(", ")}.`);
  const known = new Set(headers.map(headerKey));
  const rows = grid.slice(1).flatMap((line, i) => {
    const cells: Cells = {};
    found.forEach((h, c) => {
      if (h) cells[h] = plain(line[c]);
    });
    if (Object.values(cells).every((v) => v === null || squash(v) === "")) return [];
    const get: Reader = (h) => plain(line[at.get(headerKey(h))!]);
    return [{ row: i + 2, cells, get }];
  });
  return { rows, extra: found.filter((h): h is string => !!h && !known.has(headerKey(h))) };
}

export const hashCells = (cells: Cells) =>
  createHash("sha256")
    .update(JSON.stringify(Object.entries(cells).filter(([, v]) => v !== null)))
    .digest("hex");

/** A text value, or nothing when the cell is blank or says NA. */
export const named = (v: unknown) => {
  const text = squash(v);
  return text && !/^n\/?a$/i.test(text) ? text : null;
};
