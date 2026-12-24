import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "./db";
import { METRICS_SHEET, type Cells, type MetricsRow } from "./metrics-workbook";

type Known = {
  id: string;
  match_key: string;
  batch_id: string | null;
  missing: boolean;
  hash: string;
  cells: Cells;
  title: string;
  start: string | null;
};
export type Change = {
  type: "new" | "modified" | "unchanged" | "possible_deletion" | "ambiguous";
  record: Known | null;
  row: MetricsRow | null;
  issues: string[];
};
export type ImportSummary = Record<Change["type"], number> & {
  /** The version this preview was compared with. */
  base: string | null;
  /** Changes if the comparison would come out differently. */
  fingerprint: string;
  untitled: number[];
  extra_columns: string[];
};

const norm = (title: string) => title.toLowerCase().replace(/\s+/g, " ").trim();
const keyOf = (title: string, start: string | null) => `${norm(title)}|${start ?? ""}`;
const group = <T>(items: T[], key: (item: T) => string) => {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
};

/**
 * The sheet has no IDs. A row is the same training when its title and start date match, or when the
 * title alone matches exactly one record on each side (its start date was corrected).
 * Rows that cannot be told apart are left out and reported.
 */
export function compare(rows: MetricsRow[], known: Known[]): Change[] {
  const changes: Change[] = [];
  const found = (row: MetricsRow, record: Known) =>
    changes.push({
      type: record.hash === row.hash && !record.missing ? "unchanged" : "modified",
      record,
      row,
      issues: row.batch.source_notes,
    });

  const byKey = group(known, (k) => keyOf(k.title, k.start));
  let left: MetricsRow[] = [];
  const used = new Set<string>();
  for (const same of group(rows, (r) => keyOf(r.title, r.batch.start_date)).values()) {
    if (same.length > 1) {
      for (const row of same)
        changes.push({
          type: "ambiguous",
          record: null,
          row,
          issues: [
            `Rows ${same.map((r) => r.row).join(", ")} have the same title and start date. Tell them apart in the sheet, for example with a batch number in the title.`,
          ],
        });
      // The records behind them are still in the sheet, so they are not reported as missing.
      for (const k of byKey.get(keyOf(same[0].title, same[0].batch.start_date)) ?? [])
        used.add(k.id);
      continue;
    }
    const record = byKey.get(keyOf(same[0].title, same[0].batch.start_date))?.[0];
    if (record) {
      used.add(record.id);
      found(same[0], record);
    } else left.push(same[0]);
  }
  const spare = group(
    known.filter((k) => !used.has(k.id)),
    (k) => norm(k.title),
  );
  for (const [title, same] of group(left, (r) => norm(r.title))) {
    const records = spare.get(title) ?? [];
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
  return changes.sort((a, b) => (a.row?.row ?? 1e9) - (b.row?.row ?? 1e9));
}

async function knownRecords(tx: Tx, workbookId: string): Promise<Known[]> {
  const rows = await tx`
    select distinct on (r.id) r.id, r.match_key, r.batch_id, r.missing_since_version is not null as missing,
           v.content_hash as hash, v.cells, b.course_title as title, b.start_date::text as start
    from source_records r
    join source_record_versions v on v.source_record_id = r.id
    join workbook_versions w on w.id = v.version_id
    join training_batches b on b.id = r.batch_id
    where r.workbook_id = ${workbookId} and r.sheet_name = ${METRICS_SHEET}
    order by r.id, w.version_no desc`;
  return rows as unknown as Known[];
}

export async function planImport(
  tx: Tx,
  workbookId: string,
  parsed: { rows: MetricsRow[]; untitled: number[]; extraColumns: string[] },
) {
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
        sheet_name: METRICS_SHEET,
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
  for (const { type, record, row } of changes) {
    if (type === "ambiguous") continue;
    if (type === "possible_deletion") {
      await tx`update source_records set missing_since_version = ${versionId} where id = ${record!.id}`;
      continue;
    }
    let recordId = record?.id;
    const values = {
      ...row!.batch,
      account_id: accounts.get(row!.account?.toLowerCase() ?? "") ?? null,
      category_id: categories.get(row!.category?.toLowerCase() ?? "") ?? null,
    };
    const matchKey = keyOf(row!.title, row!.batch.start_date);
    if (type === "new") {
      const [batch] =
        await tx`insert into training_batches ${tx({ ...values, source: "ctadel_metrics" })} returning id`;
      const [created] = await tx`insert into source_records ${tx({
        workbook_id: workbookId,
        sheet_name: METRICS_SHEET,
        match_key: matchKey,
        batch_id: batch.id,
      })} returning id`;
      recordId = created.id;
    } else if (type === "modified") {
      await tx`update training_batches set ${tx(values)} where id = ${record!.batch_id}`;
      await tx`update source_records set match_key = ${matchKey}, missing_since_version = null
               where id = ${record!.id}`;
    }
    await tx`insert into source_record_versions ${tx({
      source_record_id: recordId!,
      version_id: versionId,
      row_number: row!.row,
      cells: tx.json(row!.cells) as never,
      content_hash: row!.hash,
    })}`;
  }
  await tx`update workbook_versions set is_active = false where workbook_id = ${workbookId} and is_active`;
  await tx`update workbook_versions set is_active = true, status = 'applied' where id = ${versionId}`;
}
