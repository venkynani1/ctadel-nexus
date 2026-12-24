import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { similarAccounts } from "@/lib/accounts";
import { trainingFigures } from "@/lib/dashboard";
import { DocumentError } from "@/lib/documents/error";
import { readLogo, reportDeck } from "@/lib/reports/deck";
import { reportExcel, type ReportFacts } from "@/lib/reports/excel";
import {
  buildReport,
  courseGroups,
  monthPeriod,
  reconcile,
  readPeriod,
  yearPeriod,
  type Period,
  type ReportRow,
} from "@/lib/reports/figures";
import { makeReport } from "@/lib/reports/make";
import { markRepeats, pairKey, unclearPairs } from "@/lib/reports/repeats";
import { monthlyComparison, reportRows, reportSource } from "@/lib/reports/source";
import { parseRequirementWorkbook } from "@/lib/requirement-workbook";
import { applyImport, parseWorkbook, planImport } from "@/lib/workbook-import";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";
import { OCTOBER, requirementWorkbook } from "./requirement-fixture";

afterAll(() => sql.end());
type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];

const TODAY = "2026-12-24";
let next = 0;
const training = (over: Partial<ReportRow>): ReportRow => ({
  id: `id-${++next}`,
  sheet: "2026",
  row: next,
  title: `Course ${next}`,
  category: "CTaDel",
  subCategory: null,
  account: "Acme",
  location: null,
  trainerType: null,
  trainer: null,
  vendor: null,
  handledBy: null,
  remarks: null,
  start: "2026-10-05",
  end: "2026-10-06",
  startText: null,
  endText: null,
  dateQuality: "exact",
  receivedMonth: "2026-10-01",
  receivedText: "Oct",
  status: "Completed",
  column: "completed",
  ...over,
});
const october = monthPeriod(2026, 10);
const report = (rows: ReportRow[], period: Period = october) =>
  buildReport(markRepeats(rows), period, TODAY);

describe("which trainings a report counts", () => {
  it("counts a training in the month it began, and names those still running", () => {
    const rows = [
      training({ start: "2026-09-20", end: "2026-10-01" }),
      training({ start: "2026-10-31", end: "2026-10-31" }),
      training({ start: "2026-08-01", end: "2026-12-01" }),
      training({ start: "2026-09-01", end: "2026-09-30" }),
      training({ start: "2026-11-01", end: "2026-11-02" }),
    ];
    const r = report(rows);
    expect(r.counted.map((x) => x.id)).toEqual([rows[1].id]);
    expect(r.continuing.map((x) => x.id)).toEqual([rows[0].id, rows[2].id]);
    expect(r.checks.find((x) => x.name === "Began earlier")?.rows).toHaveLength(2);
    // Over the year every training is counted once, so the months add up.
    const months = [8, 9, 10, 11].map((m) => report(rows, monthPeriod(2026, m)).totals.total);
    expect(months).toEqual([1, 2, 1, 1]);
    expect(report(rows, yearPeriod(2026)).totals.total).toBe(5);
  });

  it("shows a training completed after month end as On Going, and keeps the source status", () => {
    const row = training({ start: "2026-10-26", end: "2026-11-06" });
    const [counted] = report([row]).counted;
    expect(counted).toMatchObject({ column: "ongoing", status: "Completed", ranOn: true });
    expect(report([row], monthPeriod(2026, 11)).counted).toHaveLength(0);
  });

  it("never counts a training without usable dates, and names it", () => {
    const rows = [
      training({ dateQuality: "month_only", start: null, end: null, startText: "Oct" }),
      training({ dateQuality: "suspect", start: "2026-10-01", end: "2004-10-02" }),
      training({ dateQuality: "missing", start: null, end: null, status: "WIP", column: "wip" }),
    ];
    const r = report(rows);
    expect(r.totals.total).toBe(0);
    expect(r.undated).toHaveLength(3);
    expect(r.checks[0].name).toBe("Dates");
  });

  it("lists a status without a report column instead of counting it", () => {
    const r = report([training({ status: "Closed", column: null }), training({})]);
    expect(r.totals.total).toBe(1);
    expect(r.otherStatus).toHaveLength(1);
    expect(r.checks.some((c) => c.message.includes("Closed"))).toBe(true);
  });

  it("counts a training entered on two sheets once, and says where the other row is", () => {
    const same = { title: "Prompt Design", trainer: "Asha Rao" };
    const a = training({ ...same, sheet: "2026", row: 16 });
    const b = training({ ...same, sheet: "Demand Based", trainer: "Asha" });
    const r = report([a, b, training({ title: "Unrelated" })]);
    expect(r.totals.total).toBe(2);
    expect(r.repeated).toMatchObject([{ id: b.id, repeats: "sheet 2026, row 16" }]);
    expect(r.received.counted.total).toBe(2);
    // A cancelled row gives way to the one that took place.
    const off = { ...a, column: "cancelled" as const };
    expect(report([off, b]).counted.map((x) => x.id)).toEqual([b.id]);
  });

  it("keeps trainings apart that only look alike", () => {
    const pair = (one: Partial<ReportRow>, two: Partial<ReportRow>) =>
      report([training({ title: "Kiro", ...one }), training({ title: "Kiro", ...two })]).totals
        .total;
    expect(pair({ trainer: "Asha" }, { trainer: "Ben", sheet: "Demand Based" })).toBe(2);
    expect(pair({ trainer: "Asha" }, { trainer: null, sheet: "Demand Based" })).toBe(2);
    expect(pair({ account: "Acme" }, { account: "Zen" })).toBe(2);
    expect(pair({ title: "Kiro Batch 1" }, { title: "Kiro Batch 2" })).toBe(2);
    expect(pair({}, { end: "2026-10-09" })).toBe(2);
    expect(pair({}, {})).toBe(1);
  });

  it("asks only about pairs that could be one training, and follows the answer", () => {
    const a = training({ title: "GenAI for Leaders", trainer: "Asha Rao" });
    const rows = [
      a,
      training({ title: "Leaders AI awareness", trainer: "Asha", sheet: "Demand Based" }),
      training({ title: "GenAI for Leaders", trainer: "Ben", sheet: "Demand Based" }),
      training({ title: "GenAI for Leaders", start: "2026-10-20", end: "2026-10-21" }),
    ];
    const open = unclearPairs(markRepeats(rows));
    expect(open.map(([x, y]) => [x.id, y.id])).toEqual([[rows[0].id, rows[1].id]]);
    const key = pairKey(...open[0]);
    expect(pairKey(open[0][1], open[0][0])).toBe(key);
    expect(pairKey({ ...a, title: "Other" }, open[0][1])).not.toBe(key);
    const marked = markRepeats(rows, (x, y) => pairKey(x, y) === key);
    expect(marked.filter((r) => r.repeats).map((r) => r.id)).toEqual([rows[1].id]);
  });

  it("reads the period, and falls back to the current month", () => {
    expect(readPeriod({ month: "10", year: "2026" }, TODAY)).toEqual(october);
    expect(readPeriod({ month: "all", year: "2026" }, TODAY)).toEqual(yearPeriod(2026));
    expect(readPeriod({ year: "x" }, TODAY)).toEqual(monthPeriod(2026, 12));
  });

  it("finds totals that do not agree", () => {
    const r = report([training({}), training({ account: null })]);
    expect(reconcile(r)).toEqual([]);
    expect(reconcile({ ...r, categories: [] })).not.toEqual([]);
    expect(reconcile({ ...r, totals: { ...r.totals, total: 9 } })).not.toEqual([]);
  });

  it("groups batches of one course by status", () => {
    const { counted } = report(
      [1, 2, 3].map((n) =>
        training({ title: `AWS Kiro - Batch ${n}`, ...(n === 3 && { column: "ongoing" }) }),
      ),
    );
    expect(courseGroups(counted).map((g) => g.label)).toEqual([
      "AWS Kiro – 2 Batches",
      "AWS Kiro - Batch 3",
    ]);
  });
});

const facts = (rows: ReportRow[], period = october): ReportFacts => ({
  report: report(rows, period),
  source: {
    name: "Training Requirement Status",
    version: { no: 3, file: "a.xlsx", uploadedAt: new Date("2026-12-24") },
  },
  gone: 0,
  ...(period.type === "annual" && {
    months: monthlyComparison(rows, period.year),
    participation: [],
  }),
});
const open = (file: Buffer) => unzipSync(new Uint8Array(file));
const slides = (file: Buffer) => {
  const files = open(file);
  return Object.keys(files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
    .map((f) => strFromU8(files[f]));
};
const words = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)</g)].map((m) => m[1]).join(" | ");

describe("PowerPoint report", () => {
  it("makes the four slides of the monthly deck with matching numbers", async () => {
    const rows = [
      training({ title: "A & B <Basics>" }),
      training({ category: "Demand Based", subCategory: "Tech", account: null }),
      training({ category: "Mavericks", status: "On Going", column: "ongoing" }),
    ];
    const deck = slides(await reportDeck(facts(rows), new Map()));
    expect(deck).toHaveLength(4);
    expect(words(deck[0])).toContain("October 2026");
    expect(words(deck[2])).toContain("A &amp; B &lt;Basics&gt;");
    expect(words(deck[3])).toContain("TECHNOLOGY PROGRAMMES");
    for (const s of deck) expect(s).toContain("Hexaware  ·  Hexavarsity");
  });

  it("adds slides when there is too much for one, and loses nothing", async () => {
    const rows = [
      ...Array.from({ length: 23 }, (_, i) => training({ account: `Account ${i}` })),
      ...Array.from({ length: 60 }, (_, i) =>
        training({ category: "Demand Based", title: `A rather long programme title number ${i}` }),
      ),
      ...Array.from({ length: 15 }, () => training({ account: "Busy" })),
    ];
    const deck = slides(await reportDeck(facts(rows), new Map()));
    expect(deck.length).toBeGreaterThan(6);
    const all = words(deck.join(""));
    for (const r of rows) expect(all).toContain(r.title);
  });

  it("refuses a name that cannot fit instead of spilling over", async () => {
    const rows = [training({ title: "word ".repeat(80) })];
    await expect(reportDeck(facts(rows), new Map())).rejects.toThrow(DocumentError);
  });

  it("makes an annual deck with an editable chart, and an empty month without failing", async () => {
    const file = await reportDeck(facts([training({})], yearPeriod(2026)), new Map());
    const files = open(file);
    expect(files["ppt/charts/chart1.xml"]).toBeDefined();
    expect(files["ppt/embeddings/chart1.xlsx"]).toBeDefined();
    expect(words(slides(file).join(""))).toContain("Trainings Each Month");
    expect(slides(await reportDeck(facts([]), new Map()))).toHaveLength(4);
  });

  it("reads a logo's type and size from the picture itself", () => {
    const png = Buffer.alloc(30);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(200, 16);
    png.writeUInt32BE(100, 20);
    expect(readLogo(png)).toMatchObject({ extension: "png", width: 200, height: 100 });
    expect(readLogo(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("Excel report", () => {
  const sheetXml = (file: Buffer, n: number) =>
    strFromU8(open(file)[`xl/worksheets/sheet${n}.xml`]);

  it("has the five sheets, with filters, frozen headers, real dates and formulas", () => {
    const file = reportExcel(facts([training({ account: "=cmd()" }), training({})]));
    const book = strFromU8(open(file)["xl/workbook.xml"]);
    expect([...book.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "Executive Summary",
      "Detailed Training Records",
      "Account-wise Summary",
      "Category-wise Summary",
      "Data Quality",
    ]);
    const detail = sheetXml(file, 2);
    expect(detail).toContain("<autoFilter");
    expect(detail).toContain('state="frozen"');
    expect(detail).toContain("<conditionalFormatting");
    expect(detail).toContain("<v>46300</v>"); // 5 October 2026
    // Text from the workbook is never run as a formula.
    expect(detail).not.toContain("<f>cmd");
    expect(sheetXml(file, 1)).toContain("SUMPRODUCT");
  });
});

describe("Requirement workbook", () => {
  it("reads the three sheets, and keeps the received month apart from the dates", async () => {
    const parsed = await parseRequirementWorkbook(requirementWorkbook(OCTOBER()));
    expect(parsed.kind).toBe("requirement_status");
    expect(parsed.rows).toHaveLength(10);
    expect(parsed.rows[0].batch).toMatchObject({
      course_title: "Java - Batch 1",
      received_month: "2026-09-01",
      start_date: "2026-09-28",
      source_status: "Completed",
      status_key: "completed",
    });
    expect(parsed.rows[4].batch).toMatchObject({ date_quality: "missing", start_date: null });
    expect(parsed.rows[8]).toMatchObject({ category: "Demand Based", sheet: "Demand Based" });
  });

  it("names a missing column instead of guessing", async () => {
    await expect(
      parseWorkbook(requirementWorkbook({}, "Month|Category|Training Name|Unit/Account|Status")),
    ).rejects.toThrow(/Start Date/);
  });
});

async function load(tx: Tx, file: Buffer) {
  const [w] = await tx`select id from master_workbooks where kind = 'requirement_status'`;
  // The rest of the test database must not count. All of this is rolled back.
  await tx`update training_batches set archived_at = now() where source = 'requirement_status'`;
  await tx`update source_records set batch_id = null where workbook_id = ${w.id}`;
  const parsed = await parseWorkbook(file);
  const path = `test/${Math.random()}`;
  await tx`insert into stored_files (path, data) values (${path}, ${file})`;
  const [v] = await tx`
    insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status)
    values (${w.id}, 9000, 'r.xlsx', ${path}, 'x', ${file.length}, 'preview') returning id`;
  const plan = await planImport(tx, w.id, parsed);
  await applyImport(
    tx,
    w.id,
    v.id,
    plan.changes.filter((c) => c.type !== "possible_deletion"),
    parsed.kind,
  );
}

describe("reports from the database", () => {
  it("makes both files of one report, and the dashboard agrees", () =>
    inTransaction(async (tx) => {
      await tx`update reporting_sources set left_out_sheets = '{}'`;
      await load(tx, requirementWorkbook(OCTOBER(" zz")));
      const admin = await addUser(tx, "super_admin");
      await actAs(tx, admin);
      const rows = await reportRows(tx, await reportSource(tx));
      const r = report(rows);
      expect(r.totals).toEqual({
        total: 6,
        completed: 3,
        ongoing: 2,
        scheduled: 0,
        wip: 0,
        cancelled: 1,
      });
      expect(r.undated.map((c) => c.row.title)).toEqual(["Kafka zz"]);
      const excel = await makeReport(tx, october, "excel", TODAY);
      const slidesFile = await makeReport(tx, october, "powerpoint", TODAY);
      expect(excel.name).toBe("CTaDel_External_Trainings_Oct26.xlsx");
      expect(slidesFile.name).toBe("CTaDel_External_Trainings_Oct26.pptx");
      expect(words(slides(slidesFile.data)[1])).toContain("Overall Trainings — Oct 2026 | 6 ");
      expect(await tx`select 1 from documents where kind like 'monthly_%'`).toHaveLength(0);
      expect((await trainingFigures(tx, 2026, TODAY)).months[9].value).toBe(6);
    }));

  it("lets a joined spelling count under the other name, and separates it again", () =>
    inTransaction(async (tx) => {
      await load(tx, requirementWorkbook(OCTOBER(" zz")));
      await actAs(tx, await addUser(tx, "super_admin"));
      const names = async () =>
        report(await reportRows(tx, await reportSource(tx))).accounts.map((a) => a.name);
      expect(await names()).toEqual(expect.arrayContaining(["Acme zz", "Acmee zz"]));
      await tx`update accounts set merged_into = (select id from accounts where name = 'Acme zz')
               where name = 'Acmee zz'`;
      expect(await names()).not.toContain("Acmee zz");
      expect(
        await refused(
          tx,
          (
            sp,
          ) => sp`update accounts set merged_into = (select id from accounts where name = 'Acmee zz')
                     where name = 'Acme zz'`,
        ),
      ).toMatch(/one account directly/);
      await tx`update accounts set merged_into = null where name = 'Acmee zz'`;
      expect(await names()).toContain("Acmee zz");
    }));

  it("keeps report settings and report making to the right people", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      await actAs(tx, viewer);
      const changed = await tx`update reporting_sources set left_out_sheets = '{2026}' returning 1`;
      expect(changed).toHaveLength(0);
      await refused(
        tx,
        (sp) =>
          sp`insert into report_runs (report_type, year, month, status) values ('monthly', 2026, 1, 'ready')`,
      );
      await actAsOwner(tx);
    }));
});

describe("accounts that look alike", () => {
  it("suggests spellings, not different names", () => {
    const pairs = similarAccounts(
      [
        "Air Canada",
        "Aircanada",
        "Meta, ACG",
        "ACG & Meta",
        "Toyota",
        "Toyato",
        "Visa",
        "Vista",
      ].map((name, i) => ({ id: String(i), name, trainings: 10 - i })),
    );
    expect(pairs.map((p) => `${p.join.name} > ${p.keep.name}`)).toEqual([
      "Aircanada > Air Canada",
      "ACG & Meta > Meta, ACG",
      "Toyato > Toyota",
    ]);
  });
});
