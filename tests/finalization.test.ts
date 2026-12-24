import { afterAll, describe, expect, it } from "vitest";
import { unsupportedNumbers } from "@/lib/ai/assistant";
import { mentions, runLookup, type Lookup } from "@/lib/ai/lookups";
import { attendanceSummaries } from "@/lib/attendance";
import { readBlocks } from "@/lib/attendance-sheet";
import { auditFilters, describeAudit, readAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth";
import { filterChoices, readFilters, repositoryItems } from "@/lib/documents/repository";
import { checkUpload } from "@/lib/documents/upload";
import { strToU8, zipSync } from "fflate";
import { addAttendance, ATTENDANCE_GRID } from "./attendance-fixture";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";
import { docx, pdf } from "./fixtures";

afterAll(() => sql.end());
type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];

async function person(tx: Tx, id: string) {
  const granted = await tx`select module || '.' || action as p from permissions
                           where has_permission(module, action)`;
  return { id, permissions: new Set(granted.map((g) => g.p)) } as unknown as CurrentUser;
}
const NONE: Lookup = {
  lookup: "trainings",
  course: [],
  account: [],
  vendor: [],
  trainer: [],
  category: [],
  status: [],
  year: null,
  month: null,
  upcoming: false,
  feedback_missing: false,
  workbook: null,
  group_by: null,
};
const file = async (tx: Tx, kind: string, extra: Record<string, unknown> = {}) => {
  const path = crypto.randomUUID();
  await tx`insert into stored_files (path, data) values (${path}, ${Buffer.from("x")})`;
  const row = {
    kind,
    file_name: `${kind}.pdf`,
    storage_path: path,
    content_type: "application/pdf",
    size_bytes: 1,
    sha256: path,
    ...extra,
  };
  // No "returning": it would also need read access.
  await tx`insert into documents ${tx(row)}`;
  return path;
};

describe("attendance", () => {
  it("reads every block and leaves grades out", () => {
    const { blocks, untitled } = readBlocks(ATTENDANCE_GRID);
    expect(untitled).toEqual([]);
    expect(blocks.map((b) => [b.title, b.dates, b.people.length])).toEqual([
      ["Kafka Basics", ["2026-03-02", "2026-03-04"], 3],
      ["Rust Basics", ["2026-04-01"], 1],
    ]);
    expect(blocks[0].people.map((p) => p.met)).toEqual([true, false, true]);
    expect(JSON.stringify(blocks)).not.toContain("G4");
    expect(readBlocks([[null, "Emp ID", "Name", new Date(), "Status"]]).untitled).toEqual([1]);
  });

  it("links a list to one training only, and a restored workbook brings its lists back", () =>
    inTransaction(async (tx) => {
      await tx`insert into training_batches ${tx(
        [
          { course_title: "Kafka Basics", start_date: "2026-03-01", end_date: "2026-03-05" },
          // The same title at another time, and the other workbook, must not be mixed in.
          { course_title: "Kafka Basics", start_date: "2026-08-01", end_date: "2026-08-05" },
          { course_title: "Rust Basics", start_date: "2026-04-01", end_date: "2026-04-01" },
          { course_title: "Rust Basics", start_date: "2026-03-30", end_date: "2026-04-02" },
        ].map((b) => ({ ...b, source: "ctadel_metrics", date_quality: "exact" })),
      )}`;
      await tx`insert into training_batches (course_title, start_date, end_date, source, date_quality)
        values ('Kafka Basics', '2026-03-01', '2026-03-05', 'requirement_status', 'exact')`;
      await addAttendance(tx);
      const first = await attendanceSummaries(tx);
      expect(first).toHaveLength(2);
      const kafka = first.find((r) => r.title === "Kafka Basics")!;
      const [b] =
        await tx`select start_date::text as d, source from training_batches where id = ${kafka.batch_id}`;
      expect(b).toEqual({ d: "2026-03-01", source: "ctadel_metrics" });
      expect(first.find((r) => r.title === "Rust Basics")!.batch_id).toBeNull();
      // Leave counts as a mark that is not Present: 3 of 5.
      expect([kafka.people, kafka.met, kafka.sessions, kafka.present]).toEqual([3, 2, 2, 60]);

      await addAttendance(tx, (blocks) => {
        blocks[0].people.pop();
        blocks[0].hash = crypto.randomUUID();
      });
      expect((await attendanceSummaries(tx)).find((r) => r.title === "Kafka Basics")!.people).toBe(
        2,
      );
      await addAttendance(tx);
      const again = (await attendanceSummaries(tx)).find((r) => r.title === "Kafka Basics")!;
      expect([again.people, again.id]).toEqual([3, kafka.id]);
    }));
});

describe("document repository", () => {
  it("shows each person only what their modules allow", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      const admin = await addUser(tx, "admin");
      const [v] = await tx`insert into vendors (name) values ('Vendor, One') returning id`;
      for (const kind of ["vendor_quotation", "trainer_evaluation", "training_feedback"])
        await file(tx, kind, { vendor_id: v.id, created_by: admin, course_title: "Zebra course" });
      const kinds = async () =>
        (await repositoryItems(tx, readFilters({ q: "zebra" }), 50)).map((r) => r.kind).sort();
      await actAs(tx, viewer);
      expect(await kinds()).toEqual(["training_feedback"]);
      await actAsOwner(tx);
      await actAs(tx, admin);
      expect(await kinds()).toEqual([
        "trainer_evaluation",
        "training_feedback",
        "vendor_quotation",
      ]);
      const [item] = await repositoryItems(
        tx,
        readFilters({ kind: "vendor_quotation", q: "zebra" }),
        5,
      );
      expect([item.vendor, item.person]).toEqual(["Vendor, One", "Test admin"]);
      const choices = await filterChoices(tx);
      expect(choices.vendors).toContain("Vendor, One");
      expect(choices.people).toContain("Test admin");
      expect(
        await repositoryItems(tx, readFilters({ q: "zebra", to: "2020-01-01" }), 5),
      ).toHaveLength(0);
    }));

  it("lets an Admin add a quotation, a Viewer nothing, and nobody rewrite a file's record", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      const admin = await addUser(tx, "admin");
      const owner = await addUser(tx, "super_admin");
      await actAs(tx, viewer);
      expect(await refused(tx, (s) => file(s, "trainer_profile"))).toMatch(/row-level/);
      await actAsOwner(tx);
      await actAs(tx, admin);
      const path = await file(tx, "vendor_quotation");
      expect(await refused(tx, (s) => file(s, "master_workbook"))).toMatch(/row-level/);
      expect(
        await tx`update documents set archived_at = now() where storage_path = ${path} returning id`,
      ).toHaveLength(0);
      await actAsOwner(tx);
      await actAs(tx, owner);
      expect(
        await tx`update documents set archived_at = now() where storage_path = ${path} returning id`,
      ).toHaveLength(1);
      expect(
        await refused(
          tx,
          (s) => s`update documents set file_name = 'x' where storage_path = ${path}`,
        ),
      ).toMatch(/permission denied/);
    }));

  it("checks an uploaded file by its content", () => {
    expect(checkUpload(pdf("x"), "quote.exe")).toEqual({ name: "quote.pdf", type: "pdf" });
    expect(checkUpload(docx(["x"]), "a/b.docx").name).toBe("a b.docx");
    expect(() => checkUpload(Buffer.from("MZ..."), "quote.pdf")).toThrow(/Use a PDF/);
    const macro = Buffer.from(
      zipSync({ "word/document.xml": strToU8("x"), "word/vbaProject.bin": strToU8("x") }),
    );
    expect(() => checkUpload(macro, "a.docx")).toThrow(/macros/);
  });

  it("ignores filter values that are not real", () => {
    const f = readFilters({
      kind: "constructor",
      type: "exe",
      from: "2026-02-30",
      to: ["2026-01-01"],
    });
    expect([f.kind, f.type, f.from, f.to]).toEqual(["", "", "", ""]);
    expect(auditFilters({ area: "toString", from: "2026-13-01" })).toEqual({
      q: "",
      area: "",
      from: "",
      to: "",
    });
  });
});

describe("assistant", () => {
  it("matches whole short words and the start of longer ones", () => {
    expect(mentions("AI in PowerPoint", ["AI"])).toBe(true);
    expect(mentions("Maintaining aid lists", ["AI"])).toBe(false);
    expect(mentions("Prompting with Copilot", ["GenAI", "prompt"])).toBe(true);
    expect(mentions("C# basics", ["C#"])).toBe(true);
    expect(mentions(null, ["x"])).toBe(false);
    expect(mentions(null, [])).toBe(true);
  });

  it("finds figures that the records do not hold", () => {
    const evidence = "Rust | ₹1,200.50 | 2026-09-02 | 14";
    expect(unsupportedNumbers("1. Rust cost ₹1200.50 on 2 September 2026.", evidence)).toEqual([]);
    expect(unsupportedNumbers("Rust ran 15 times for 1,201.", evidence)).toEqual(["15", "1201"]);
  });

  it("refuses what the person may not see, whatever the model asks for", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      const admin = await addUser(tx, "admin");
      const [v] = await tx`insert into vendors (name) values ('Quagga Labs') returning id`;
      await tx`insert into vendor_quotations ${tx([
        { vendor_id: v.id, course_title: "Quagga", rate_per_hour: "900", currency: "INR" },
        { vendor_id: v.id, course_title: "Quagga", rate_per_hour: "20", currency: "USD" },
        { vendor_id: v.id, course_title: "Quagga", rate_per_hour: "800.5", currency: "INR" },
      ])}`;
      const ask = { ...NONE, lookup: "quotations" as const, course: ["quagga"] };
      await actAs(tx, viewer);
      expect(await runLookup(tx, await person(tx, viewer), ask)).toEqual({
        denied: "vendor rates and costs",
      });
      expect(
        await runLookup(tx, await person(tx, viewer), { ...ask, lookup: "attendance" }),
      ).toEqual({ denied: "attendance records" });
      await actAsOwner(tx);
      await actAs(tx, admin);
      const found = await runLookup(tx, await person(tx, admin), ask);
      if ("denied" in found) throw new Error("denied");
      expect(found.rows.map((r) => [r[2], r[5]])).toEqual([
        ["₹800.5", "INR"],
        ["₹900", "INR"],
        ["$20", "USD"],
      ]);
      expect(found.notes[0]).toMatch(/not converted/);
    }));

  it("selects by the month a training began in, and says what has no dates", () =>
    inTransaction(async (tx) => {
      const admin = await addUser(tx, "super_admin");
      const base = {
        source: "ctadel_metrics",
        source_status: "Completed",
        status_key: "completed",
      };
      await tx`insert into training_batches ${tx([
        {
          ...base,
          course_title: "Okapi A",
          start_date: "2026-01-28",
          end_date: "2026-02-03",
          date_quality: "exact",
          overall_rating: 4.5,
        },
        {
          ...base,
          course_title: "Okapi B",
          start_date: "2026-02-10",
          end_date: "2026-02-11",
          date_quality: "exact",
          overall_rating: null,
        },
        {
          ...base,
          course_title: "Okapi C",
          start_date: "2026-03-10",
          end_date: "2026-03-11",
          date_quality: "exact",
          overall_rating: null,
        },
        {
          ...base,
          course_title: "Okapi D",
          start_date: null,
          end_date: null,
          date_quality: "missing",
          overall_rating: null,
        },
      ])}`;
      await actAs(tx, admin);
      const user = await person(tx, admin);
      const q = {
        ...NONE,
        course: ["okapi"],
        workbook: "ctadel_metrics" as const,
        year: 2026,
        month: 2,
      };
      const feb = await runLookup(tx, user, q);
      const missing = await runLookup(tx, user, { ...q, feedback_missing: true });
      if ("denied" in feb || "denied" in missing) throw new Error("denied");
      expect(feb.rows.map((r) => r[0])).toEqual(["Okapi B"]);
      expect(feb.notes.join(" ")).toMatch(/1 matching training began earlier/);
      expect(feb.notes.join(" ")).toMatch(/1 matching training has no complete dates/);
      expect(missing.rows.map((r) => r[0])).toEqual(["Okapi B"]);
      // A lookup the model fills with nonsense is still harmless.
      expect(
        await runLookup(tx, user, { ...q, year: 99999, month: 1.5, course: ["' or 1=1 --"] }),
      ).toMatchObject({ total: 0 });
    }));
});

describe("audit log", () => {
  it("names records, narrows by area, and logs an import once", () =>
    inTransaction(async (tx) => {
      const owner = await addUser(tx, "super_admin");
      await actAs(tx, owner);
      const [v] = await tx`insert into vendors (name) values ('Tapir Tech') returning id`;
      await tx`insert into vendor_aliases (vendor_id, alias) values (${v.id}, 'Tapir')`;
      const [first] = await readAudit(tx, { q: "tapir tech", area: "vendors" });
      expect(describeAudit(first)).toBe("added vendor Tapir Tech");
      expect(await readAudit(tx, { q: "tapir tech", area: "integrations" })).toHaveLength(0);
      expect(await readAudit(tx, { q: "tapir tech", to: "2020-01-01" })).toHaveLength(0);

      const count = async () => Number((await tx`select count(*) as n from audit_logs`)[0].n);
      const before = await count();
      await tx`insert into accounts (name) values ('Not importing')`;
      expect(await count()).toBe(before + 1);
      await tx`select set_config('nexus.importing', 'on', true)`;
      await tx`insert into accounts (name) values ('Importing')`;
      expect(await count()).toBe(before + 1);
    }));

  it("gives record names only to people who can read the log", () =>
    inTransaction(async (tx) => {
      const viewer = await addUser(tx, "viewer");
      const [v] = await tx`insert into vendors (name) values ('Tapir Tech') returning id`;
      await actAs(tx, viewer);
      expect((await tx`select audit_label('vendors', ${v.id}) as l`)[0].l).toBeNull();
      expect(await readAudit(tx)).toHaveLength(0);
    }));
});
