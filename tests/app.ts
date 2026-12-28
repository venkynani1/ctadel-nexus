import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { TransactionSql } from "postgres";
import { readReportData, type ReportPayload } from "@/lib/reports/source";
import { templatesFrom } from "@/lib/templates";
import type { ParsedWorkbook } from "@/lib/workbook";
import { compile, type Sql } from "@/worker/db";
import { reportData } from "@/worker/pages";

templatesFrom(async (name) => new Uint8Array(await readFile(path.join("templates", name))));

/** As a PostgreSQL value in text form, the way Neon receives it. */
const asText = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : Array.isArray(v)
      ? `{${v.map((x) => (x === null ? "NULL" : `"${String(x).replace(/["\\]/g, "\\$&")}"`)).join(",")}}`
      : String(v);

/** Runs one of the Worker's queries inside a test's transaction. */
export async function rows<T = Record<string, unknown>>(tx: TransactionSql, query: Sql) {
  const { text, params } = compile(query);
  return (await tx.unsafe(
    text,
    params.map((p) => tx.typed(asText(p) as never, 25)) as never[],
  )) as unknown as T[];
}

export async function loadReport(tx: TransactionSql) {
  const payload: Record<string, unknown> = {};
  for (const [name, query] of Object.entries(reportData("")))
    payload[name] = JSON.parse((await rows<{ j: string }>(tx, query))[0].j);
  return readReportData(payload as ReportPayload);
}

const zip = Buffer.from("504b0304", "hex");
/** What the browser does with a workbook it has read. `file` only has to differ between versions. */
export async function openImport(
  tx: TransactionSql,
  parsed: ParsedWorkbook,
  file: Uint8Array = Buffer.concat([zip, Buffer.from(randomUUID())]),
) {
  const upload = randomUUID();
  const part = (kind: string, data: string) =>
    tx`insert into upload_parts (upload_id, kind, position, data, created_by)
       values (${upload}, ${kind}, 0, ${data}, current_user_id())`;
  await part("file", Buffer.from(file).toString("base64"));
  await part("rows", JSON.stringify(parsed.rows));
  const lists = parsed.attendance?.length ? 1 : 0;
  if (lists) await part("attendance", JSON.stringify(parsed.attendance));
  const about = {
    untitled: parsed.untitled,
    extraColumns: parsed.extraColumns,
    sheets: parsed.sheets,
    notes: parsed.notes,
  };
  const [{ id }] = await tx`select open_import(${upload}, ${parsed.kind}, 'test.xlsx', null,
    ${tx.json({ file: 1, rows: 1, attendance: lists })}, ${tx.json(about)}) as id`;
  const [{ summary }] = await tx`select summary from import_runs where version_id = ${id}`;
  return { id: id as string, summary };
}
export const confirmImport = (tx: TransactionSql, id: string) =>
  tx`select confirm_import(${id}::uuid)`;
