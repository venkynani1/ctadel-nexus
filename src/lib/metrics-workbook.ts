import "server-only";
import { createHash } from "node:crypto";
import readExcelFile, { readSheet } from "read-excel-file/node";
import { FileError, zipEntries } from "./source-file";

export const METRICS_SHEET = "Training Template";

/** Every column of the sheet, as the brief and the workbook name them. "Status" is there twice. */
const HEADERS = [
  "Month",
  "Training Type",
  "Category",
  "Sub-Category",
  "TSR related ?",
  "Intended target audience",
  "TSR Name",
  "Unit",
  "Account Name/ Source_Request",
  "Location",
  "Region Trained For",
  "Mode of Training",
  "Course_Title",
  "Course_Start_Date",
  "Course_End_Date",
  "Start Time",
  "End Time",
  "Full Duration (Hrs)",
  "Executed By",
  "Trainer Type",
  "Trainer Name",
  "Trainer Emp ID",
  "Nominated (Count)",
  "Attended (Count)",
  "Status",
  "Total Number of Sessions Planned",
  "Min Number of session to be Present",
  "Feedback - Admin",
  "Feedback - Material",
  "Feedback - Trainer",
  "Overall Rating",
  "Cost (INR)",
  "Cost (USD)",
  "Waiver provided",
  "Skills",
  "Tagged to TSR",
  "Certification",
  "AWE Points (INR)",
  "AWE Points Status",
  "Trainer Email ID",
  "Status (2)",
  "LMS uploaded",
] as const;
type Header = (typeof HEADERS)[number];

export type Cells = Record<string, string | number | boolean | null>;

export type MetricsRow = {
  /** Where the row is in this file only. Never used to recognise a record. */
  row: number;
  cells: Cells;
  hash: string;
  title: string;
  account: string | null;
  category: string | null;
  batch: {
    course_title: string;
    training_type: string | null;
    sub_category: string | null;
    unit: string | null;
    mode: string | null;
    location: string | null;
    region: string | null;
    trainer_type: string | null;
    trainer_name: string | null;
    start_date: string | null;
    end_date: string | null;
    start_date_text: string | null;
    end_date_text: string | null;
    start_time_text: string | null;
    end_time_text: string | null;
    date_quality: "exact" | "missing" | "suspect";
    duration_hours: number | null;
    handled_by: string | null;
    nominated: number | null;
    attended: number | null;
    sessions_planned: number | null;
    min_sessions: number | null;
    source_status: string | null;
    status_key: string | null;
    feedback_admin: number | null;
    feedback_material: number | null;
    feedback_trainer: number | null;
    overall_rating: number | null;
    source_notes: string[];
  };
};

const squash = (v: unknown) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
const headerKey = (v: unknown) => squash(v).toLowerCase().replace(/\s/g, "");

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

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v);

export async function parseMetricsWorkbook(data: Buffer) {
  if (!zipEntries(data).includes("xl/workbook.xml"))
    throw new FileError("Upload an Excel file (.xlsx).");
  let names: string[];
  let sheet: unknown[][];
  try {
    names = (await readExcelFile(data)).map((s) => s.sheet);
    if (!names.includes(METRICS_SHEET)) {
      if (names.includes("Demand Based"))
        throw new FileError(
          "This is the Training Requirement Status workbook. Its import arrives in Phase 4. Upload the CTaDel Metrics workbook here.",
        );
      throw new FileError(`This workbook has no "${METRICS_SHEET}" sheet.`);
    }
    sheet = (await readSheet(data, METRICS_SHEET)) as unknown[][];
  } catch (cause) {
    if (cause instanceof FileError) throw cause;
    throw new FileError("This workbook could not be read.");
  }

  const counts = new Map<string, number>();
  const found = (sheet[0] ?? []).map((h) => {
    const name = squash(h);
    if (!name) return null;
    const n = (counts.get(headerKey(h)) ?? 0) + 1;
    counts.set(headerKey(h), n);
    return n > 1 ? `${name} (${n})` : name;
  });
  const at = new Map(found.flatMap((h, i) => (h ? [[headerKey(h), i] as const] : [])));
  const missing = HEADERS.filter((h) => !at.has(headerKey(h)));
  if (missing.length)
    throw new FileError(`The "${METRICS_SHEET}" sheet is missing columns: ${missing.join(", ")}.`);
  const known = new Set(HEADERS.map(headerKey));
  const extraColumns = found.filter((h): h is string => h !== null && !known.has(headerKey(h)));

  const rows: MetricsRow[] = [];
  const untitled: number[] = [];
  sheet.slice(1).forEach((line, i) => {
    const row = i + 2;
    const cells: Cells = {};
    found.forEach((h, c) => {
      if (h) cells[h] = plain(line[c]);
    });
    if (Object.values(cells).every((v) => v === null)) return;
    const get = (h: Header) => plain(line[at.get(headerKey(h))!]);
    const title = squash(get("Course_Title"));
    if (!title) return void untitled.push(row);
    rows.push(readRow(row, cells, title, get));
  });
  return { rows, untitled, extraColumns, sheets: names };
}

function readRow(
  row: number,
  cells: Cells,
  title: string,
  get: (h: Header) => string | number | boolean | null,
): MetricsRow {
  const notes: string[] = [];
  const words = (h: Header) => squash(get(h)) || null;
  const named = (h: Header) => {
    const v = words(h);
    return v && !/^n\/?a$/i.test(v) ? v : null;
  };
  /** A number inside its limits, or nothing plus a note that says what the sheet holds. */
  const number = (h: Header, { max = 1e5, whole = false, note = true } = {}) => {
    const v = get(h);
    if (typeof v === "number" && v >= 0 && v <= max && (!whole || Number.isInteger(v)))
      return Math.round(v * 100) / 100;
    if (note && named(h)) notes.push(`${h} is "${words(h)}"`);
    return null;
  };
  const score = (h: Header) => number(h, { max: 5 });

  const start = get("Course_Start_Date");
  const end = get("Course_End_Date");
  let quality: "exact" | "missing" | "suspect" = "exact";
  if (!isDate(start) || !isDate(end)) {
    quality = "missing";
    notes.push("Start or end date is missing or not a date");
  } else {
    const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    const years = [start, end].map((d) => Number(d.slice(0, 4)));
    if (days < 0 || days > 366 || years.some((y) => y < 2015 || y > 2040)) {
      quality = "suspect";
      notes.push(`Dates look wrong: ${start} to ${end}`);
    }
  }
  const status = words("Status");
  const group = statusKey(status);
  if (!group) notes.push(status ? `Status "${status}" is not a known status` : "Status is blank");
  const nominated = number("Nominated (Count)", { whole: true });
  const attended = number("Attended (Count)", { whole: true });
  if (nominated !== null && attended !== null && attended > nominated)
    notes.push(`Attended (${attended}) is more than nominated (${nominated})`);

  return {
    row,
    cells,
    hash: createHash("sha256")
      .update(JSON.stringify(Object.entries(cells).filter(([, v]) => v !== null)))
      .digest("hex"),
    title,
    account: named("Account Name/ Source_Request"),
    category: named("Category"),
    batch: {
      course_title: title,
      training_type: named("Training Type"),
      sub_category: named("Sub-Category"),
      unit: named("Unit"),
      mode: named("Mode of Training"),
      location: named("Location"),
      region: named("Region Trained For"),
      trainer_type: named("Trainer Type"),
      trainer_name: named("Trainer Name"),
      start_date: isDate(start) ? start : null,
      end_date: isDate(end) ? end : null,
      start_date_text: isDate(start) ? null : words("Course_Start_Date"),
      end_date_text: isDate(end) ? null : words("Course_End_Date"),
      start_time_text: words("Start Time"),
      end_time_text: words("End Time"),
      date_quality: quality,
      duration_hours: number("Full Duration (Hrs)"),
      handled_by: named("Executed By"),
      nominated,
      attended,
      // "Self paced" is a normal entry here, not a problem to report.
      sessions_planned: number("Total Number of Sessions Planned", { whole: true, note: false }),
      min_sessions: number("Min Number of session to be Present", { whole: true, note: false }),
      source_status: status,
      status_key: group,
      feedback_admin: score("Feedback - Admin"),
      feedback_material: score("Feedback - Material"),
      feedback_trainer: score("Feedback - Trainer"),
      overall_rating: score("Overall Rating"),
      source_notes: notes,
    },
  };
}
