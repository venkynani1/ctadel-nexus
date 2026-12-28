import { afterAll, describe, expect, it } from "vitest";
import { readBlocks } from "@/lib/attendance-sheet";
import { auditFilters, describeAudit, type AuditEntry } from "@/lib/audit";
import { attendanceSummaries, readAudit } from "@/worker/pages";
import { rows } from "./app";
import { addAttendance, ATTENDANCE_GRID } from "./attendance-fixture";
import { actAs, addUser, inTransaction, sql } from "./db";

afterAll(() => sql.end());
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
      const first = await rows(tx, attendanceSummaries({}));
      expect(first).toHaveLength(2);
      const kafka = first.find((r) => r.title === "Kafka Basics")!;
      const [b] =
        await tx`select start_date::text as d, source from training_batches where id = ${String(kafka.batch_id)}`;
      expect(b).toEqual({ d: "2026-03-01", source: "ctadel_metrics" });
      expect(first.find((r) => r.title === "Rust Basics")!.batch_id).toBeNull();
      // Leave counts as a mark that is not Present: 3 of 5.
      expect([kafka.people, kafka.met, kafka.sessions, kafka.present]).toEqual([3, 2, 2, 60]);

      await addAttendance(tx, (blocks) => {
        blocks[0].people.pop();
        blocks[0].hash = crypto.randomUUID();
      });
      expect(
        (await rows(tx, attendanceSummaries({}))).find((r) => r.title === "Kafka Basics")!.people,
      ).toBe(2);
      await addAttendance(tx);
      const again = (await rows(tx, attendanceSummaries({}))).find(
        (r) => r.title === "Kafka Basics",
      )!;
      expect([again.people, again.id]).toEqual([3, kafka.id]);
    }));
});

describe("audit log", () => {
  it("ignores filter values that are not real", () =>
    expect(auditFilters({ area: "toString", from: "2026-13-01" })).toEqual({
      q: "",
      area: "",
      from: "",
      to: "",
    }));

  it("names records, narrows by area, and logs an import once", () =>
    inTransaction(async (tx) => {
      const owner = await addUser(tx, "super_admin");
      await actAs(tx, owner);
      const [v] = await tx`insert into vendors (name) values ('Tapir Tech') returning id`;
      await tx`insert into vendor_aliases (vendor_id, alias) values (${v.id}, 'Tapir')`;
      const log = (q: Record<string, string>) =>
        rows<AuditEntry>(tx, readAudit(new URLSearchParams(q), 50));
      const [first] = await log({ q: "tapir tech", area: "vendors" });
      expect(describeAudit(first)).toBe("added vendor Tapir Tech");
      expect(await log({ q: "tapir tech", area: "integrations" })).toHaveLength(0);
      expect(await log({ q: "tapir tech", to: "2020-01-01" })).toHaveLength(0);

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
      expect(await rows(tx, readAudit(new URLSearchParams(), 50))).toHaveLength(0);
    }));
});
