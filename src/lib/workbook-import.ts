import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { attendanceNote } from "./attendance";
import type { Tx } from "./db";
import { parseMetricsWorkbook } from "./metrics-workbook";
import { looksLikeRequirements, parseRequirementWorkbook } from "./requirement-workbook";
import type { Cells, ImportRow, ParsedWorkbook } from "./workbook";

type Known = {
  id: string;
  match_key: string;
  batch_id: string | null;
  missing: boolean;
  hash: string;
  cells: Cells;
  sheet: string;
};
export type Change = {
  type: "new" | "modified" | "unchanged" | "possible_deletion" | "ambiguous";
  record: Known | null;
  row: ImportRow | null;
  issues: string[];
};
export type ImportSummary = Record<Change["type"], number> & {
  /** The version this preview was compared with. */
  base: string | null;
  /** Changes if the comparison would come out differently. */
  fingerprint: string;
  untitled: ParsedWorkbook["untitled"];
  extra_columns: string[];
  sheets: string[];
  notes: string[];
  attendance?: string;
};

export const parseWorkbook = async (data: Buffer) =>
  looksLikeRequirements(data) ? parseRequirementWorkbook(data) : parseMetricsWorkbook(data);

const matchKey = (row: ImportRow) => `${row.identity}|${row.batch.start_date ?? ""}`;
const rowKey = (row: ImportRow) => `${row.sheet}|${matchKey(row)}`;
const knownKey = (k: Known) => `${k.sheet}|${k.match_key}`;
/** Without the start date, which is always last. */
const undated = (key: string) => key.slice(0, key.lastIndexOf("|"));
const group = <T>(items: T[], key: (item: T) => string) => {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
};

/**
 * The sheets have no IDs. A row is the same training when its title and start date match (on the
 * Requirement sheets also the account or location), or when everything but the date matches exactly one record on each side (its start date was corrected).
 * Rows that cannot be told apart are left out and reported.
 */
export function compare(rows: ImportRow[], known: Known[]): Change[] {
  const changes: Change[] = [];
  const found = (row: ImportRow, record: Known) =>
    changes.push({
      type: record.hash === row.hash && !record.missing ? "unchanged" : "modified",
      record,
      row,
      issues: row.batch.source_notes,
    });

  const byKey = group(known, knownKey);
  let left: ImportRow[] = [];
  const used = new Set<string>();
  for (const same of group(rows, rowKey).values()) {
    if (same.length > 1) {
      for (const row of same)
        changes.push({
          type: "ambiguous",
          record: null,
          row,
          issues: [
            `Rows ${same.map((r) => r.row).join(", ")} on ${row.sheet} have the same title and start date. If they are one training, delete the extra row. If not, tell them apart, for example with a batch number in the title.`,
          ],
        });
      // The records behind them are still in the sheet, so they are not reported as missing.
      for (const k of byKey.get(rowKey(same[0])) ?? []) used.add(k.id);
      continue;
    }
    const record = byKey.get(rowKey(same[0]))?.[0];
    if (record) {
      used.add(record.id);
      found(same[0], record);
    } else left.push(same[0]);
  }
  const spare = group(
    known.filter((k) => !used.has(k.id)),
    (k) => undated(knownKey(k)),
  );
  for (const [key, same] of group(left, (r) => undated(rowKey(r)))) {
    const records = spare.get(key) ?? [];
    if (same.length === 1 && records.length === 1) {
      used.add(records[0].id);
      found(same[0], records[0]);
      left = left.filter((r) => r !== same[0]);
    }
  }
  for (const row of left)
    changes.push({ type: "new", record: null, row, issues: row.batch.source_notes });
  for (const record of known)
    if (!used.has(record.id) && !record.missing)
      changes.push({ type: "possible_deletion", record, row: null, issues: [] });
  const sheets = [...new Set(rows.map((r) => r.sheet))];
  const place = (c: Change) => (c.row ? sheets.indexOf(c.row.sheet) * 1e7 + c.row.row : 1e12);
  return changes.sort((a, b) => place(a) - place(b));
}

async function knownRecords(tx: Tx, workbookId: string): Promise<Known[]> {
  const rows = await tx`
    select distinct on (r.id) r.id, r.match_key, r.batch_id, r.missing_since_version is not null as missing,
           v.content_hash as hash, v.cells, r.sheet_name as sheet
    from source_records r
    join source_record_versions v on v.source_record_id = r.id
    join workbook_versions w on w.id = v.version_id
    where r.workbook_id = ${workbookId}
    order by r.id, w.version_no desc`;
  return rows as unknown as Known[];
}

export async function planImport(tx: Tx, workbookId: string, parsed: ParsedWorkbook) {
  const changes = compare(parsed.rows, await knownRecords(tx, workbookId));
  const [active] =
    await tx`select id from workbook_versions where workbook_id = ${workbookId} and is_active`;
  const count = (t: Change["type"]) => changes.filter((c) => c.type === t).length;
  const summary: ImportSummary = {
    new: count("new"),
    modified: count("modified"),
    unchanged: count("unchanged"),
    possible_deletion: count("possible_deletion"),
    ambiguous: count("ambiguous"),
    base: active?.id ?? null,
    fingerprint: createHash("sha256")
      .update(
        changes.map((c) => `${c.type}:${c.record?.id ?? ""}:${c.row?.hash ?? ""}`).join("\n") +
          (active?.id ?? ""),
      )
      .digest("hex"),
    untitled: parsed.untitled,
    extra_columns: parsed.extraColumns,
    sheets: parsed.sheets,
    notes: parsed.notes,
    attendance: parsed.attendance && (await attendanceNote(tx, parsed.attendance)),
  };
  return { changes, summary };
}

export async function savePreview(
  tx: Tx,
  versionId: string,
  { changes, summary }: Awaited<ReturnType<typeof planImport>>,
) {
  const [run] = await tx`
    insert into import_runs (version_id, status, summary)
    values (${versionId}, 'preview', ${tx.json(summary)}) returning id`;
  const listed = changes.filter((c) => c.type !== "unchanged" || c.issues.length > 0);
  if (listed.length)
    await tx`insert into import_changes ${tx(
      listed.map((c) => ({
        import_run_id: run.id,
        source_record_id: c.record?.id ?? null,
        change_type: c.type,
        sheet_name: c.row?.sheet ?? c.record!.sheet,
        row_number: c.row?.row ?? null,
        before_cells: c.record ? tx.json(c.record.cells) : null,
        after_cells: c.row ? tx.json(c.row.cells) : null,
        issues: c.issues,
      })),
    )}`;
  return run.id as string;
}

/** Finds each name, or adds it, and returns the IDs by lower-case name. */
async function ids(tx: Tx, table: "accounts" | "training_categories", names: (string | null)[]) {
  const wanted = [
    ...new Map(names.flatMap((n) => (n ? [[n.toLowerCase(), n] as const] : []))).values(),
  ];
  const map = new Map<string, string>();
  const load = async () => {
    for (const r of await tx`select id, lower(name) as name from ${tx(table)}`)
      map.set(r.name, r.id);
    if (table === "accounts")
      for (const r of await tx`select account_id as id, lower(alias) as name from account_aliases`)
        map.set(r.name, r.id);
  };
  await load();
  const missing = wanted.filter((n) => !map.has(n.toLowerCase()));
  if (missing.length) {
    await tx`insert into ${tx(table)} ${tx(missing.map((name) => ({ name })))} on conflict do nothing`;
    await load();
  }
  return map;
}

/** Applies a plan inside the caller's transaction, so a failure leaves everything as it was. */
export async function applyImport(
  tx: Tx,
  workbookId: string,
  versionId: string,
  changes: Change[],
  source: ParsedWorkbook["kind"],
) {
  const rows = changes.flatMap((c) => (c.row && c.type !== "ambiguous" ? [c.row] : []));
  const accounts = await ids(
    tx,
    "accounts",
    rows.map((r) => r.account),
  );
  const categories = await ids(
    tx,
    "training_categories",
    rows.map((r) => r.category),
  );
  const values = (row: ImportRow) => ({
    ...row.batch,
    account_id: accounts.get(row.account?.toLowerCase() ?? "") ?? null,
    category_id: categories.get(row.category?.toLowerCase() ?? "") ?? null,
    source_sheet: row.sheet,
    source_row: row.row,
  });

  // New rows go in together. One statement each would be slow against a database across a network.
  const added = changes
    .filter((c) => c.type === "new")
    .map((c) => ({ row: c.row!, batch: randomUUID(), record: randomUUID() }));
  await inChunks(added, async (part) => {
    await tx`insert into training_batches ${tx(
      part.map((a) => ({ id: a.batch, source, ...values(a.row) })),
    )}`;
    await tx`insert into source_records ${tx(
      part.map((a) => ({
        id: a.record,
        workbook_id: workbookId,
        sheet_name: a.row.sheet,
        match_key: matchKey(a.row),
        batch_id: a.batch,
      })),
    )}`;
  });
  for (const { type, record, row } of changes) {
    if (type === "possible_deletion")
      await tx`update source_records set missing_since_version = ${versionId} where id = ${record!.id}`;
    if (type !== "modified") continue;
    await tx`update training_batches set ${tx(values(row!))} where id = ${record!.batch_id}`;
    await tx`update source_records set match_key = ${matchKey(row!)}, missing_since_version = null
             where id = ${record!.id}`;
  }

  const seen = [
    ...added,
    ...changes.flatMap((c) =>
      c.type === "modified" || c.type === "unchanged"
        ? [{ row: c.row!, batch: c.record!.batch_id!, record: c.record!.id }]
        : [],
    ),
  ];
  await inChunks(
    seen,
    (part) =>
      tx`insert into source_record_versions ${tx(
        part.map(({ row, record }) => ({
          source_record_id: record,
          version_id: versionId,
          row_number: row.row,
          cells: tx.json(row.cells) as never,
          content_hash: row.hash,
        })),
      )}`,
  );
  await inChunks(
    seen.flatMap(({ row, batch }) => (row.cost ? [{ batch_id: batch, ...row.cost }] : [])),
    (part) => tx`insert into commercial_records ${tx(part)}
      on conflict (batch_id) do update set cost_per_hour = excluded.cost_per_hour,
        total_cost = excluded.total_cost, source_text = excluded.source_text,
        pr_number = excluded.pr_number, po_number = excluded.po_number, grn_status = excluded.grn_status
      where (commercial_records.cost_per_hour, commercial_records.total_cost, commercial_records.source_text,
             commercial_records.pr_number, commercial_records.po_number, commercial_records.grn_status)
        is distinct from (excluded.cost_per_hour, excluded.total_cost, excluded.source_text,
             excluded.pr_number, excluded.po_number, excluded.grn_status)`,
  );
  // Rows move when others are added above them, even when their own text is unchanged.
  await tx`update training_batches b set source_row = v.row_number
           from source_record_versions v join source_records r on r.id = v.source_record_id
           where v.version_id = ${versionId} and b.id = r.batch_id
             and b.source_row is distinct from v.row_number`;
  await tx`update workbook_versions set is_active = false where workbook_id = ${workbookId} and is_active`;
  await tx`update workbook_versions set is_active = true, status = 'applied' where id = ${versionId}`;
}

/** PostgreSQL takes at most 65,534 values in one statement. */
async function inChunks<T>(items: T[], work: (part: T[]) => PromiseLike<unknown>) {
  for (let i = 0; i < items.length; i += 500) await work(items.slice(i, i + 500));
}
