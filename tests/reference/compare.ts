// The comparison as the app made it before it moved into the database (plan_import). It stays here as
// the reference: a test gives both the same workbooks and expects the same answer.
import type { Cells, ImportRow } from "@/lib/workbook";

export type Known = {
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
