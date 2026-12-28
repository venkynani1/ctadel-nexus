import { afterAll, describe, expect, it } from "vitest";
import { parseMetricsWorkbook } from "@/lib/metrics-workbook";
import type { ParsedWorkbook } from "@/lib/workbook";
import { parseWorkbook } from "@/lib/workbook-import";
import { confirmImport, openImport } from "./app";
import { actAs, addUser, inTransaction, refused, sql } from "./db";
import { metricsWorkbook, type Course } from "./metrics-fixture";
import { compare, type Known } from "./reference/compare";
import { OCTOBER, requirementWorkbook } from "./requirement-fixture";

afterAll(() => sql.end());
type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];

/** An owner of master data, and workbooks without any record. All of it is rolled back. */
async function clean(tx: Tx) {
  await tx`delete from source_record_versions`;
  await tx`delete from record_links`;
  await tx`delete from import_changes`;
  await tx`delete from source_records`;
  const user = await addUser(tx, "super_admin");
  await actAs(tx, user);
}
const known = async (tx: Tx) =>
  (await tx`
    select distinct on (r.id) r.id, r.match_key, r.batch_id, r.missing_since_version is not null as missing,
           v.content_hash as hash, v.cells, r.sheet_name as sheet
    from source_records r join source_record_versions v on v.source_record_id = r.id
    join workbook_versions w on w.id = v.version_id order by r.id, w.version_no desc`) as unknown as Known[];

/** A small generator, so a failure can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

describe("imports in the database", () => {
  it(
    "reaches the same comparison as the earlier code, over many random workbooks",
    () =>
      inTransaction(async (tx) => {
        await clean(tx);
        for (let seed = 1; seed <= 12; seed++) {
          const next = random(seed * 7919);
          const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)];
          const courses: Course[] = Array.from({ length: 5 + Math.floor(next() * 30) }, () => ({
            title: pick([
              "Java",
              "Java | Batch 2",
              "Kafka",
              " Go  Lang",
              "C#",
              "Rust “2”",
              "SQL\\n",
            ]),
            start: pick(["2026-08-11", "2026-08-12", "2026-09-01", null, "2026-10-05"]),
            end: "2026-12-01",
            nominated: pick([10, 20, null]),
          }));
          const parsed = await parseMetricsWorkbook(await metricsWorkbook(courses));
          const before = await known(tx);
          const expected = compare(parsed.rows, before).map((c) =>
            [
              c.type,
              c.record?.id ?? "",
              c.row ? `${c.row.row}:${c.row.hash}` : "",
              c.issues.join("|"),
            ].join("~"),
          );
          const { id, summary } = await openImport(tx, parsed);
          const actual = await tx`
          select p.change_type, coalesce(p.record_id::text, '') as record,
                 coalesce(r.row_number || ':' || r.content_hash, '') as row, p.issues
          from plan_import(${id}::uuid) p left join import_rows r on r.id = p.row_id`;
          expect(
            actual
              .map((a) => [a.change_type, a.record, a.row, a.issues.join("|")].join("~"))
              .sort(),
            `seed ${seed}`,
          ).toEqual(expected.sort());
          expect(summary.new + summary.modified + summary.unchanged + summary.ambiguous).toBe(
            parsed.rows.length,
          );
          await confirmImport(tx, id);
        }
      }),
    60_000,
  );

  it("keeps the values the earlier code kept", () =>
    inTransaction(async (tx) => {
      await clean(tx);
      const parsed = await parseWorkbook(requirementWorkbook(OCTOBER(" qq")));
      const { id } = await openImport(tx, parsed);
      await confirmImport(tx, id);
      for (const row of parsed.rows) {
        const [b] = await tx`
          select b.*, b.start_date::text as start_date, b.end_date::text as end_date,
                 b.received_month::text as received_month, a.name as account, c.name as category,
                 v.content_hash, m.cost_per_hour::float, m.total_cost::float
          from training_batches b join source_records r on r.batch_id = b.id
          join source_record_versions v on v.source_record_id = r.id and v.version_id = ${id}
          left join accounts a on a.id = b.account_id left join training_categories c on c.id = b.category_id
          left join commercial_records m on m.batch_id = b.id
          where r.sheet_name = ${row.sheet} and v.row_number = ${row.row}`;
        for (const [name, value] of Object.entries(row.batch))
          expect(name === "duration_hours" && b[name] ? Number(b[name]) : b[name], name).toEqual(
            value,
          );
        expect([b.account?.toLowerCase(), b.category?.toLowerCase(), b.content_hash]).toEqual([
          row.account?.toLowerCase(),
          row.category?.toLowerCase(),
          row.hash,
        ]);
        if (row.cost) expect(b.cost_per_hour).toBe(row.cost.cost_per_hour);
      }
    }));

  const parse = async (courses: Course[]) => parseMetricsWorkbook(await metricsWorkbook(courses));

  it("does not trust what the browser says", () =>
    inTransaction(async (tx) => {
      await clean(tx);
      const good = await parse([{ title: "A" }]);
      const change = (edit: (p: ParsedWorkbook) => void) => {
        const copy = structuredClone(good);
        edit(copy);
        return refused(tx, (sp) => openImport(sp, copy));
      };
      expect(await change((p) => (p.rows[0].batch.overall_rating = 50))).toMatch(
        /could not be read/,
      );
      expect(await change((p) => (p.rows[0].batch.start_date = "2027-99-01"))).toMatch(/could not/);
      expect(await change((p) => (p.rows[0].batch.end_date = "2020-01-01"))).toMatch(/could not/);
      expect(await change((p) => (p.rows[0].sheet = "Other"))).toMatch(/does not import/);
      expect(await refused(tx, (sp) => openImport(sp, good, Buffer.from("<html>")))).toMatch(
        /Upload an Excel file/,
      );
      // A made-up fingerprint changes nothing: the database works out its own.
      const lie = structuredClone(good);
      lie.rows[0].hash = "0".repeat(64);
      const { id } = await openImport(tx, lie);
      const [r] = await tx`select content_hash from import_rows where version_id = ${id}`;
      expect(r.content_hash).toBe(good.rows[0].hash);
    }));

  it("refuses a missing piece, a second confirmation and a comparison that is out of date", () =>
    inTransaction(async (tx) => {
      await clean(tx);
      expect(
        await refused(
          tx,
          (sp) => sp`select open_import(gen_random_uuid(), 'ctadel_metrics', 'a.xlsx', null,
            '{"file":1}', '{}')`,
        ),
      ).toMatch(/Part of the file did not arrive/);
      const one = await openImport(tx, await parse([{ title: "A" }, { title: "B" }]));
      await confirmImport(tx, one.id);
      expect(await refused(tx, (sp) => confirmImport(sp, one.id))).toMatch(/no longer open/);
      const two = await openImport(tx, await parse([{ title: "A" }]));
      await tx`update source_records set missing_since_version = ${one.id}`;
      expect(await refused(tx, (sp) => confirmImport(sp, two.id))).toMatch(/records changed/);
    }));

  it("lets only people who manage master data import", () =>
    inTransaction(async (tx) => {
      const parsed = await parse([{ title: "A" }]);
      await actAs(tx, await addUser(tx, "admin"));
      expect(await refused(tx, (sp) => openImport(sp, parsed))).toMatch(/row-level security/);
    }));
});
