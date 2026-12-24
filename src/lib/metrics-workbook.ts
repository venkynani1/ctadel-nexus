import "server-only";
import { ATTENDANCE_SHEET, parseAttendance } from "./attendance-sheet";
import { FileError } from "./source-file";
import {
  days,
  hashCells,
  isDate,
  named as text,
  norm,
  readTable,
  sheetNames,
  squash,
  statusKey,
  type Cells,
  type ImportRow,
  type ParsedWorkbook,
  type Reader,
} from "./workbook";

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

export async function parseMetricsWorkbook(data: Buffer): Promise<ParsedWorkbook> {
  const sheets = sheetNames(data);
  if (!sheets.includes(METRICS_SHEET))
    throw new FileError(`This workbook has no "${METRICS_SHEET}" sheet.`);
  const table = await readTable(data, METRICS_SHEET, HEADERS);
  const rows: ImportRow[] = [];
  const untitled: ParsedWorkbook["untitled"] = [];
  for (const { row, cells, get } of table.rows) {
    const title = squash(get("Course_Title"));
    if (title) rows.push(readRow(row, cells, title, get));
    else untitled.push({ sheet: METRICS_SHEET, row });
  }
  const attendance = await parseAttendance(data, sheets);
  return {
    kind: "ctadel_metrics",
    sheets: attendance.blocks.length ? [METRICS_SHEET, ATTENDANCE_SHEET] : [METRICS_SHEET],
    rows,
    untitled,
    extraColumns: table.extra,
    notes: attendance.notes,
    attendance: attendance.blocks,
  };
}

function readRow(row: number, cells: Cells, title: string, read: Reader): ImportRow {
  const get = (h: Header) => read(h);
  const notes: string[] = [];
  const words = (h: Header) => squash(get(h)) || null;
  const named = (h: Header) => text(get(h));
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
    const length = days(start, end);
    const years = [start, end].map((d) => Number(d.slice(0, 4)));
    if (length < 0 || length > 366 || years.some((y) => y < 2015 || y > 2040)) {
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
    sheet: METRICS_SHEET,
    row,
    cells,
    hash: hashCells(cells),
    title,
    identity: norm(title),
    cost: null,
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
