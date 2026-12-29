import { afterAll, describe, expect, it } from "vitest";
import { niceMax } from "@/components/charts";
import { describeAudit } from "@/lib/audit";
import { topWithOther, trainingFigures } from "@/lib/dashboard";
import { newPassword, temporaryPassword } from "@/lib/password";
import { readAudit } from "@/worker/pages";
import { loadReport, rows } from "./app";
import { actAs, addUser, inTransaction, sql } from "./db";

afterAll(() => sql.end());

describe("monthly activity", () => {
  it("counts a training in every month it ran in, once in the year, and leaves doubtful dates out", () =>
    inTransaction(async (tx) => {
      // A far-off year keeps this independent of any data already in the database.
      await tx`insert into training_batches (course_title, start_date, end_date, date_quality, status_key, source)
        select t, s::date, e::date, q, k, 'requirement_status' from (values
        ('Spans three months', '2098-01-31', '2098-03-01', 'exact', 'completed'),
        ('Starts the year before', '2097-12-20', '2098-01-01', 'exact', 'completed'),
        ('Outside', '2097-05-01', '2097-05-02', 'exact', 'completed'),
        ('Typing error in the year', '2098-06-01', '2004-06-02', 'suspect', 'scheduled')) v (t, s, e, q, k)`;
      await tx`update reporting_sources set workbook_id =
        (select id from master_workbooks where kind = 'requirement_status')`;
      await actAs(tx, await addUser(tx, "super_admin"));
      const f = trainingFigures(await loadReport(tx), 2098, "2098-12-31");
      expect(f.months.map((m) => m.value)).toEqual([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(f.totals).toMatchObject({ total: 2, completed: 2, scheduled: 0 });
      expect(f.years).toContain(2097);
    }));
});

describe("audit log", () => {
  it("lists newest first by number, not by text", () =>
    inTransaction(async (tx) => {
      for (let i = 0; i < 12; i++) await tx`select write_audit('test', 'x', null, '{}')`;
      const ids = (await rows(tx, readAudit(new URLSearchParams(), 200))).map((r) => Number(r.id));
      expect(ids).toEqual([...ids].sort((a, b) => b - a));
    }));
});

describe("helpers", () => {
  it("folds the tail into Other without losing any count", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ label: `A${i}`, value: 12 - i }));
    const short = topWithOther(rows);
    expect(short).toHaveLength(8);
    expect(short.at(-1)!.label).toBe("Other (5)");
    const sum = (r: typeof rows) => r.reduce((s, x) => s + x.value, 0);
    expect(sum(short)).toBe(sum(rows));
  });

  it("rounds the chart scale up", () => {
    expect([0, 4, 7, 13, 57, 100, 101].map(niceMax)).toEqual([4, 4, 8, 20, 80, 100, 200]);
  });

  it("makes temporary passwords that pass the password rule", () => {
    for (let i = 0; i < 50; i++)
      expect(newPassword.safeParse(temporaryPassword()).success).toBe(true);
    expect(newPassword.safeParse("short1").success).toBe(false);
    expect(newPassword.safeParse("only-letters-here").success).toBe(false);
  });

  it.each([
    ["training_batches", "added training batch"],
    ["training_categories", "added training category"],
    ["training_statuses", "added training status"],
    ["integrations", "added integration"],
  ])("names one %s record", (entity, text) => {
    const entry = {
      id: "1",
      occurred_at: "2026-12-24T00:00:00Z",
      actor_email: null,
      subject: null,
      entity_id: "1",
      details: {},
    };
    expect(describeAudit({ ...entry, action: "insert", entity })).toBe(text);
  });

  it("writes readable audit lines", () => {
    expect(
      describeAudit({
        id: "1",
        occurred_at: "2026-12-24T00:00:00Z",
        actor_email: "boss@example.test",
        subject: "asha@example.test",
        action: "update",
        entity: "profiles",
        entity_id: "1",
        details: { role_key: { from: "viewer", to: "admin" } },
      }),
    ).toBe("changed user asha@example.test: role key from viewer to admin");
  });
});
