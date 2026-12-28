import { strFromU8, unzipSync } from "fflate";
import { readSheet } from "read-excel-file/universal-single-thread";
import { z } from "zod";
import type { CommentReport, ReportComment, SkippedRow } from "./comment-report-check";
import { arrayBuffer, detectType, FileError } from "./file-type";
import { squash } from "./workbook";

/**
 * Reads the consolidated report of the feedback automation. Only the columns named here are read
 * from it. Names, email addresses, scores and the Pending sheet never leave this function.
 */
const SUMMARY = ["Campaign ID", "Training Name", "Generated At"] as const;
const RESPONSES = [
  "Campaign ID",
  "Response ID",
  "Submitted At",
  "Validation Status",
  "Comments",
] as const;
const MOST_ROWS = 5000;
const LONGEST = 32_767;

const moment = z.iso.datetime({ offset: true });
const isMoment = (v: unknown): v is string =>
  typeof v === "string" &&
  moment.safeParse(v.trim()).success &&
  !Number.isNaN(Date.parse(v.trim()));
const key = (v: unknown) => squash(v).toLowerCase();
const column = (i: number): string =>
  (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** Word for word. Only line endings are made alike, and characters nobody can see are removed. */
const comment = (v: unknown) =>
  String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|[\uD800-\uDFFF]/gu, "")
    .trim();
const isBlank = (text: string) => text.replace(/[\s\p{Cf}]/gu, "") === "";

const decode = (v: string) =>
  v.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[n]!,
  );
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s(?:\\w+:)?${name}="([^"]*)"`).exec(tag)?.[1] ?? "";

/** The sheets of the workbook, by name, with where each one is stored. */
function sheets(data: Uint8Array) {
  const files = unzipSync(data, {
    filter: (f) => f.name === "xl/workbook.xml" || f.name === "xl/_rels/workbook.xml.rels",
  });
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : "");
  const paths = new Map(
    [...text("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(
      ([tag]) => {
        const to = attribute(tag, "Target");
        return [attribute(tag, "Id"), to.startsWith("/") ? to.slice(1) : `xl/${to}`];
      },
    ),
  );
  return [...text("xl/workbook.xml").matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)].map(([tag]) => ({
    name: decode(attribute(tag, "name")),
    path: paths.get(/\s\w+:id="([^"]*)"/.exec(tag)?.[1] ?? "") ?? "",
  }));
}

/** Cells that hold a formula or an error instead of a plain value, such as "E4". */
function calculated(data: Uint8Array, path: string) {
  const file = unzipSync(data, { filter: (f) => f.name === path })[path];
  if (!file) throw new FileError("This file is damaged. Export the report again.");
  const found = new Set<string>();
  for (const [, tag, inside] of strFromU8(file).matchAll(
    /<(?:\w+:)?c(\s(?:[^>]*[^>/])?)?>([\s\S]*?)<\/(?:\w+:)?c>/g,
  ))
    if (/<(?:\w+:)?f[\s>/]/.test(inside) || attribute(tag ?? "", "t") === "e")
      found.add(attribute(tag ?? "", "r"));
  return found;
}

async function table<H extends string>(data: Uint8Array, wanted: string, headers: readonly H[]) {
  const named = sheets(data).filter((s) => key(s.name) === key(wanted));
  if (!named.length)
    throw new FileError(
      `This file has no "${wanted}" sheet. Choose the consolidated report of the feedback automation.`,
    );
  if (named.length > 1) throw new FileError(`This file has more than one "${wanted}" sheet.`);
  const [sheet] = named;
  const formulas = calculated(data, sheet.path);
  let grid: unknown[][];
  try {
    grid = (await readSheet(arrayBuffer(data), sheet.name, { trim: false })) as unknown[][];
  } catch {
    throw new FileError(`The "${wanted}" sheet could not be read.`);
  }
  const at = {} as Record<H, number>;
  const missing: string[] = [];
  for (const header of headers) {
    const places = (grid[0] ?? []).flatMap((h, i) => (key(h) === key(header) ? [i] : []));
    if (places.length > 1)
      throw new FileError(`The "${wanted}" sheet has more than one "${header}" column.`);
    if (!places.length) missing.push(header);
    at[header] = places[0];
  }
  if (missing.length)
    throw new FileError(`The "${wanted}" sheet is missing columns: ${missing.join(", ")}.`);
  for (const header of headers)
    for (const cell of formulas)
      if (cell.replace(/\d+$/, "") === column(at[header]))
        throw new FileError(
          `The "${wanted}" sheet has a formula or an error under "${header}" in cell ${cell}. Export the report again.`,
        );
  if (formulas.has("")) throw new FileError(`The "${wanted}" sheet has formulas. Export it again.`);
  return grid.slice(1).flatMap((line, i) => {
    const cells = Object.fromEntries(headers.map((h) => [h, line[at[h]]])) as Record<H, unknown>;
    return headers.every((h) => squash(cells[h]) === "") ? [] : [{ row: i + 2, cells }];
  });
}

export async function readCommentReport(data: Uint8Array): Promise<CommentReport> {
  if (detectType(data, "report.xlsx") !== "xlsx")
    throw new FileError("Upload an Excel file (.xlsx).");

  const summary = await table(data, "Summary", SUMMARY);
  if (summary.length !== 1 || summary[0].row !== 2)
    throw new FileError('The "Summary" sheet must have exactly one row of data, in row 2.');
  const about = summary[0].cells;
  if (typeof about["Campaign ID"] !== "string" || !about["Campaign ID"].trim())
    throw new FileError('The Campaign ID in the "Summary" sheet is missing or not text.');
  const campaign = about["Campaign ID"].trim();
  const training = squash(about["Training Name"]);
  if (!training) throw new FileError('The Training Name in the "Summary" sheet is missing.');
  if (!isMoment(about["Generated At"]))
    throw new FileError(
      'Generated At in the "Summary" sheet must be a time with its offset, such as 2026-12-28T10:30:00+05:30.',
    );

  const rows = await table(data, "Responses", RESPONSES);
  if (rows.length > MOST_ROWS)
    throw new FileError(`A report can hold up to ${MOST_ROWS} responses. This one has more.`);
  if (
    rows.some(
      ({ cells }) =>
        squash(cells["Campaign ID"]) && squash(cells["Campaign ID"]) !== squash(campaign),
    )
  )
    throw new FileError(
      "This file holds responses of more than one campaign. Export one report for each campaign.",
    );

  const comments: ReportComment[] = [];
  const skipped: SkippedRow[] = [];
  for (const { row, cells } of rows) {
    const skip = (kind: SkippedRow["kind"], why: string) => skipped.push({ row, kind, why });
    const status = squash(cells["Validation Status"]);
    const text = comment(cells.Comments);
    const id = cells["Response ID"];
    if (status.toLowerCase() !== "valid")
      skip(
        "excluded",
        status ? `Marked "${status.slice(0, 60)}".` : "It has no validation status.",
      );
    else if (isBlank(text)) skip("blank", "The comment is empty.");
    else if (!squash(cells["Campaign ID"])) skip("conflicting", "The Campaign ID is missing.");
    else if (!squash(id)) skip("conflicting", "The Response ID is missing.");
    else if (typeof id !== "string") skip("conflicting", "The Response ID is not stored as text.");
    else if (id.trim().length > 200) skip("conflicting", "The Response ID is too long.");
    else if (!isMoment(cells["Submitted At"]))
      skip("conflicting", "Submitted At is not a time with its offset.");
    else if (text.length > LONGEST) skip("conflicting", "The comment is too long.");
    else comments.push({ row, id: id.trim(), at: cells["Submitted At"].trim(), text });
  }

  const byId = Map.groupBy(comments, (c) => c.id);
  const once = [...byId.values()].flatMap((same) => {
    const [first, ...others] = same;
    if (others.some((c) => c.text !== first.text)) {
      for (const { row } of same)
        skipped.push({
          row,
          kind: "conflicting",
          why: `Rows ${same.map((c) => c.row).join(", ")} have the same Response ID but different comments.`,
        });
      return [];
    }
    for (const { row } of others)
      skipped.push({ row, kind: "excluded", why: `Repeats the response in row ${first.row}.` });
    return [first];
  });
  return {
    campaign,
    training,
    generatedAt: about["Generated At"].trim(),
    comments: once.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.row - b.row),
    skipped: skipped.sort((a, b) => a.row - b.row),
  };
}
