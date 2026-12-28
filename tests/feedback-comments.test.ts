import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";

afterAll(() => sql.end());
type Tx = Parameters<Parameters<typeof inTransaction>[0]>[0];

/** Two batches with one title, in two accounts. */
async function setUp(tx: Tx) {
  const title = `Kafka ${randomUUID()}`;
  const ids: string[] = [];
  for (const account of ["A", "B"]) {
    const [{ id: a }] =
      await tx`insert into accounts (name) values (${account + title}) returning id`;
    const [{ id }] = await tx`
      insert into training_batches (source, course_title, account_id, start_date, end_date, date_quality, overall_rating, attended)
      values ('ctadel_metrics', ${title}, ${a}, '2026-08-11', '2026-09-01', 'exact', 4.8, 20) returning id`;
    ids.push(id);
  }
  const admin = await addUser(tx, "admin");
  const viewer = await addUser(tx, "viewer");
  await actAs(tx, admin);
  return { title, batch: ids[0], twin: ids[1], admin, viewer, campaign: `C-${randomUUID()}` };
}
const row = (id: string, body = `Comment ${id}`) => ({ id, at: "2026-12-19T10:00:00+05:30", body });
const add = async (
  tx: Tx,
  batch: string,
  campaign: string,
  title: string,
  rows: unknown[],
  confirmed = true,
) =>
  (
    await tx`select import_comments(${batch}, ${campaign}, ${title}, ${tx.json(rows as never)}, ${confirmed}) as r`
  )[0].r;
const bodies = async (tx: Tx, batch: string) =>
  (await tx`select body from feedback_comments where batch_id = ${batch} order by position`).map(
    (r) => r.body,
  );

describe("imported comments in the database", () => {
  it("adds one, then the other, and nothing the third time", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title } = await setUp(tx);
      expect(await add(tx, batch, campaign, title, [row("1")])).toMatchObject({ added: 1 });
      const both = [row("1"), row("2")];
      expect(await add(tx, batch, campaign, title, both, false)).toMatchObject({
        added: 1,
        already: 1,
      });
      expect(await add(tx, batch, campaign, title, both, false)).toMatchObject({
        added: 0,
        already: 2,
      });
      expect(await add(tx, batch, campaign, title, [...both, row("3")])).toMatchObject({
        added: 1,
      });
      expect(await bodies(tx, batch)).toEqual(["Comment 1", "Comment 2", "Comment 3"]);
    }));

  it("keeps equal words of two people, the order given, and line breaks", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title } = await setUp(tx);
      await add(tx, batch, campaign, title, [
        row("9", "Good"),
        row("1", "Good"),
        row("5", "a\nத 👍"),
      ]);
      expect(await bodies(tx, batch)).toEqual(["Good", "Good", "a\nத 👍"]);
    }));

  it("never overwrites a saved comment", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title } = await setUp(tx);
      await add(tx, batch, campaign, title, [row("1", "Before")]);
      expect(await add(tx, batch, campaign, title, [row("1", "After"), row("2")])).toMatchObject({
        added: 1,
        conflicting: 1,
      });
      expect(await bodies(tx, batch)).toEqual(["Before", "Comment 2"]);
    }));

  it("needs a confirmed batch, and keeps a campaign with it", () =>
    inTransaction(async (tx) => {
      const { batch, twin, campaign, title } = await setUp(tx);
      const linked = () =>
        tx`select batch_id from feedback_campaigns where campaign_id = ${campaign}`;
      expect(await refused(tx, (sp) => add(sp, batch, campaign, title, [row("1")], false))).toMatch(
        "Confirm",
      );
      expect(await linked()).toHaveLength(0);
      await add(tx, batch, campaign, title, [row("1")]);
      expect(await refused(tx, (sp) => add(sp, twin, campaign, title, [row("2")]))).toMatch(
        "already linked to another batch",
      );
      expect(await bodies(tx, twin)).toEqual([]);
      expect(await linked()).toMatchObject([{ batch_id: batch }]);
    }));

  it("refuses another title, bad rows and a training that is gone, and saves nothing", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title } = await setUp(tx);
      const no = (t: string, rows: unknown[]) =>
        refused(tx, (sp) => add(sp, batch, campaign, t, rows));
      expect(await no("Other", [row("1")])).toMatch("another training");
      expect(await no(title.replace(" ", "-"), [row("1")])).toMatch("another training");
      for (const bad of [
        [],
        [row("")],
        [row("1", " ")],
        [row("1"), row("1", "Other")],
        [{ ...row("1"), at: "soon" }],
        [row("1"), { id: "2" }],
        [row("x".repeat(201))],
      ])
        expect(await no(title, bad)).toMatch("could not be read");
      expect(await add(tx, batch, campaign, `  ${title.toUpperCase()} `, [row("1")])).toMatchObject(
        {
          added: 1,
        },
      );
      await actAsOwner(tx);
      await tx`update training_batches set archived_at = now() where id = ${batch}`;
      const { id } = (
        await tx`select id from profiles where role_key = 'admin' order by created_at desc limit 1`
      )[0];
      await actAs(tx, id);
      expect(await no(title, [row("2")])).toMatch("no longer in the workbook");
    }));

  it("lets a reader read, and nobody write around the functions", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title, viewer } = await setUp(tx);
      await add(tx, batch, campaign, title, [row("1")]);
      for (const statement of [
        "insert into feedback_campaigns (campaign_id, batch_id) select 'x', batch_id from feedback_comments",
        "update feedback_comments set body = 'x'",
        "delete from feedback_comments",
        "update feedback_typed_comments set comments = ''",
      ])
        expect(await refused(tx, (sp) => sp.unsafe(statement))).toMatch("permission denied");
      const [{ id }] = await tx`select id from feedback_comments where batch_id = ${batch}`;
      await actAs(tx, viewer);
      expect(await bodies(tx, batch)).toEqual(["Comment 1"]);
      for (const work of [
        (sp: Tx) => add(sp, batch, campaign, title, [row("2")]),
        (sp: Tx) => sp`select save_typed_comments(${batch}, 'x', 0)`,
        (sp: Tx) => sp`select show_comment(${id}, false)`,
      ])
        expect(await refused(tx, work)).toMatch("do not have permission");
      await actAsOwner(tx);
      await tx`insert into user_permissions (user_id, module, action, granted) values (${viewer}, 'training_feedback', 'view', false)`;
      await actAs(tx, viewer);
      expect(await bodies(tx, batch)).toEqual([]);
    }));

  it("keeps typed comments, and stops one person overwriting another", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title } = await setUp(tx);
      const save = async (t: Tx, text: string, version: number) =>
        (await t`select save_typed_comments(${batch}, ${text}, ${version}) as v`)[0].v;
      expect(await save(tx, "Mine", 0)).toBe(1);
      expect(await save(tx, "Mine, edited", 1)).toBe(2);
      for (const old of [0, 1])
        expect(await refused(tx, (sp) => save(sp, "Theirs", old))).toMatch("Someone else changed");
      await add(tx, batch, campaign, title, [row("1")]);
      expect(
        await tx`select comments from feedback_typed_comments where batch_id = ${batch}`,
      ).toEqual([{ comments: "Mine, edited" }]);
    }));

  it("logs who, where and how many, but no words, and changes nothing else", () =>
    inTransaction(async (tx) => {
      const { batch, campaign, title, admin } = await setUp(tx);
      const training = () => tx`select * from training_batches where id = ${batch}`;
      const before = await training();
      await add(tx, batch, campaign, title, [row("1", "Private words")]);
      const [{ id }] = await tx`select id from feedback_comments where batch_id = ${batch}`;
      await tx`select show_comment(${id}, false)`;
      expect(await training()).toEqual(before);
      await actAsOwner(tx);
      const log =
        await tx`select actor_id, action, details from audit_logs where entity_id = ${batch}
        and action like 'comment%' order by id`;
      expect(log).toMatchObject([
        {
          actor_id: admin,
          action: "comments_imported",
          details: { campaign, selected: 1, added: 1, already: 0, conflicting: 0 },
        },
        { action: "comment_left_out" },
      ]);
      expect(JSON.stringify(log)).not.toContain("Private");
    }));
});
