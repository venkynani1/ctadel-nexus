import "server-only";
import { FileError } from "./source-file";
import {
  days,
  hashCells,
  isDate,
  named,
  norm,
  readTable,
  sheetNames,
  squash,
  statusKey,
  type BatchValues,
  type Cost,
  type ParsedWorkbook,
  type Reader,
} from "./workbook";

/** The team decided to load 2026 onwards only. Earlier year sheets stay in the stored original. */
const FIRST_YEAR = 2026;
export const DEMAND_SHEET = "Demand Based";
export const MASTERCLASS_SHEET = "Masterclass";

const YEAR_HEADERS =
  "Month|Category|Training Name|Unit/Account|Trainer Type|Start Date|End Date|Status|Handled By|Trainer|Vendor|Remarks".split(
    "|",
  );
const DEMAND_HEADERS =
  "Month|Category|Mode|Location|Training Name|Start Date|End Date|Timing|Duration|Trainer|Vendor|Status|Cost Per Hour|Total Cost|PR #".split(
    "|",
  );
const MASTERCLASS_HEADERS =
  "Month|Location|Training Name|Start Date|End Date|Timing|Duration|Trainer|Vendor|Status|Cost Per Hour|PR #|PO #|GRN Status".split(
    "|",
  );

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** 1 to 12 for "Nov", "nov " or "November". Anything else is not a month name. */
export function monthNumber(value: unknown): number | null {
  const word = norm(value);
  if (!/^[a-z]{3,9}$/.test(word)) return null;
  const n = MONTHS.indexOf(word.slice(0, 3)) + 1;
  return n || null;
}

/**
 * The sheets give the month a requirement came in without a year. The year nearest to the start
 * date is used. Without a start date, December on a year sheet can mean either year, so it stays open.
 */
function received(value: unknown, start: string | null, year: number, yearSheet: boolean) {
  const month = monthNumber(value);
  if (!month) return null;
  let chosen: number | null = month === 12 && yearSheet ? null : year;
  if (start) {
    const at = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7));
    const gap = (y: number) => Math.abs(y * 12 + month - at);
    const s = Number(start.slice(0, 4));
    chosen = [s - 1, s, s + 1].reduce((best, y) => (gap(y) < gap(best) ? y : best));
  }
  return chosen ? `${chosen}-${String(month).padStart(2, "0")}-01` : null;
}

function dates(get: Reader, year: number, notes: string[], open: boolean) {
  const start = get("Start Date");
  const end = get("End Date");
  let quality: BatchValues["date_quality"] = "exact";
  if (!isDate(start) || !isDate(end)) {
    quality = [start, end].some((v) => monthNumber(v)) ? "month_only" : "missing";
    if (open)
      notes.push(
        squash(start) || squash(end)
          ? `Dates are not complete: ${squash(start) || "blank"} to ${squash(end) || "blank"}`
          : "Start and end dates are blank",
      );
  } else {
    const years = [start, end].map((d) => Number(d.slice(0, 4)));
    if (
      days(start, end) < 0 ||
      days(start, end) > 200 ||
      years.some((y) => Math.abs(y - year) > 1)
    ) {
      quality = "suspect";
      notes.push(`Dates look wrong: ${start} to ${end}`);
    }
  }
  return {
    start_date: isDate(start) ? start : null,
    end_date: isDate(end) ? end : null,
    start_date_text: isDate(start) ? null : squash(start) || null,
    end_date_text: isDate(end) ? null : squash(end) || null,
    date_quality: quality,
  };
}

function cost(get: Reader, columns: { total?: boolean; po?: boolean }): Cost | null {
  const amount = (h: string) => {
    const v = get(h);
    return typeof v === "number" && v >= 0 && v < 1e11 ? Math.round(v * 100) / 100 : null;
  };
  const words = ["Cost Per Hour", ...(columns.total ? ["Total Cost"] : [])].flatMap((h) =>
    typeof get(h) === "string" && named(get(h)) ? [`${h}: ${squash(get(h))}`] : [],
  );
  const value: Cost = {
    cost_per_hour: amount("Cost Per Hour"),
    total_cost: columns.total ? amount("Total Cost") : null,
    source_text: words.join(". ") || null,
    pr_number: named(get("PR #")),
    po_number: columns.po ? named(get("PO #")) : null,
    grn_status: columns.po ? named(get("GRN Status")) : null,
  };
  return Object.values(value).some((v) => v !== null) ? value : null;
}

/** Reads every year sheet from 2026 on, Demand Based and Masterclass. Other sheets are not records. */
export async function parseRequirementWorkbook(data: Buffer): Promise<ParsedWorkbook> {
  const names = sheetNames(data);
  const years = names.filter((n) => /^20\d\d$/.test(n)).map(Number);
  const wanted = years.filter((y) => y >= FIRST_YEAR).sort();
  if (!wanted.length || !names.includes(DEMAND_SHEET))
    throw new FileError(
      `This workbook needs a "${FIRST_YEAR}" sheet or later, and a "${DEMAND_SHEET}" sheet.`,
    );
  const latest = wanted.at(-1)!;
  const result: ParsedWorkbook = {
    kind: "requirement_status",
    sheets: [],
    rows: [],
    untitled: [],
    extraColumns: [],
    notes: [],
  };

  const load = async (sheet: string, headers: string[], year: number) => {
    const yearSheet = sheet === String(year);
    const demand = sheet === DEMAND_SHEET;
    const table = await readTable(data, sheet, headers);
    result.sheets.push(sheet);
    result.extraColumns.push(...table.extra.map((h) => `${h} (${sheet})`));
    for (const { row, cells, get } of table.rows) {
      const title = squash(get("Training Name"));
      if (!title) {
        result.untitled.push({ sheet, row });
        continue;
      }
      const notes: string[] = [];
      const status = squash(get("Status")) || null;
      const group = statusKey(status);
      if (!group)
        notes.push(status ? `Status "${status}" is not a known status` : "Status is blank");
      const span = dates(
        get,
        year,
        notes,
        ["completed", "ongoing", "scheduled"].includes(group ?? ""),
      );
      const account = yearSheet ? named(get("Unit/Account")) : null;
      const location = yearSheet ? null : named(get("Location"));
      const category = yearSheet || demand ? named(get("Category")) : null;
      const duration = yearSheet ? null : get("Duration");
      const trusted = span.date_quality === "suspect" ? null : span.start_date;
      result.rows.push({
        sheet,
        row,
        cells,
        hash: hashCells(cells),
        title,
        identity: `${norm(title)}|${norm(account ?? location)}`,
        account,
        // The sheet is the category for these two. Their own Category column is a finer grouping.
        category: yearSheet ? category : demand ? "Demand Based" : "Masterclass",
        cost: yearSheet ? null : cost(get, { total: demand, po: !demand }),
        batch: {
          course_title: title,
          ...span,
          source_status: status,
          status_key: group,
          source_notes: notes,
          sub_category: demand ? category : null,
          mode: demand ? named(get("Mode")) : null,
          location,
          trainer_type: yearSheet ? named(get("Trainer Type")) : null,
          trainer_name: named(get("Trainer")),
          vendor_name: named(get("Vendor")),
          received_month: received(get("Month"), trusted, year, yearSheet),
          received_text: named(get("Month")),
          start_time_text: yearSheet ? null : named(get("Timing")),
          duration_hours:
            typeof duration === "number" && duration >= 0 && duration < 1e4
              ? Math.round(duration * 100) / 100
              : null,
          handled_by: yearSheet ? named(get("Handled By")) : null,
          remarks: yearSheet ? named(get("Remarks")) : null,
        },
      });
    }
  };

  for (const year of wanted) await load(String(year), YEAR_HEADERS, year);
  await load(DEMAND_SHEET, DEMAND_HEADERS, latest);
  if (names.includes(MASTERCLASS_SHEET)) await load(MASTERCLASS_SHEET, MASTERCLASS_HEADERS, latest);
  else result.notes.push(`There is no "${MASTERCLASS_SHEET}" sheet in this file.`);

  // The year before is not imported, but a training there that reaches into the first year is named.
  if (years.includes(wanted[0] - 1)) {
    const sheet = String(wanted[0] - 1);
    const imported = new Set(result.rows.map((r) => r.identity));
    const reach = (await readTable(data, sheet, YEAR_HEADERS)).rows.filter(
      ({ get }) =>
        !imported.has(`${norm(get("Training Name"))}|${norm(named(get("Unit/Account")))}`) &&
        [get("Start Date"), get("End Date")].some((d) => isDate(d) && d >= `${wanted[0]}-01-01`),
    );
    if (reach.length)
      result.notes.push(
        `The ${sheet} sheet is not imported. These rows on it have a ${wanted[0]} date, so add them to the ${wanted[0]} sheet if they belong there: ${reach
          .map(({ row, get }) => `row ${row}, ${squash(get("Training Name"))}`)
          .join("; ")}.`,
      );
  }
  return result;
}

/** Tells the two workbooks apart by their sheets, never by the file name. */
export const looksLikeRequirements = (data: Buffer) => sheetNames(data).includes(DEMAND_SHEET);
