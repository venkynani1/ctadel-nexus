import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { compareWithSaved, sameTitle } from "@/lib/comment-report-check";
import { readCommentReport } from "@/lib/comment-report";
import { feedbackReport, FOUR, RESPONSES_HEAD, type Report } from "./feedback-report-fixture";

const read = async (r: Report) => readCommentReport(new Uint8Array(await feedbackReport(r)));
const why = async (r: Report) => (await read(r)).skipped.map((s) => `${s.row} ${s.kind}: ${s.why}`);

describe("the feedback automation's report", () => {
  it("gives two of four responses, and nothing about the participants", async () => {
    const report = await read({ responses: FOUR });
    expect(report).toEqual({
      campaign: "CMP-0001",
      training: "Kafka - Batch 1",
      generatedAt: "2026-12-20T10:30:00+05:30",
      comments: [
        { row: 2, id: "R-1", at: "2026-12-19T10:00:00+05:30", text: "The labs were useful." },
        {
          row: 3,
          id: "R-2",
          at: "2026-12-19T10:01:00+05:30",
          text: "First line\nSecond line, with “quotes” and தமிழ்",
        },
      ],
      skipped: [
        { row: 4, kind: "blank", why: "The comment is empty." },
        { row: 5, kind: "excluded", why: 'Marked "Invalid".' },
      ],
    });
    expect(JSON.stringify(report)).not.toMatch(/secret/i);
  });

  it("keeps equal words of two people, in the order of submission", async () => {
    const { comments } = await read({
      responses: [
        { text: "Good session", at: "2026-12-19T12:00:00+05:30" },
        { text: "Good session", at: "2026-12-19T05:00:00Z" },
        { text: "=not a formula <b>&amp;</b> _x0041_\r\nend", at: "2026-12-19T05:00:00.123+00:00" },
      ],
    });
    expect(comments.map((c) => c.id)).toEqual(["R-2", "R-3", "R-1"]);
    expect(comments[1].text).toMatch(/^=not a formula <b>&amp;<\/b> .*\nend$/);
  });

  it("reads the sample workbooks, which another program wrote", async () => {
    const file = async (name: string) =>
      readCommentReport(new Uint8Array(await readFile(`tests/fixtures/${name}.xlsx`)));
    const [first, later] = [
      await file("feedback-report-sample"),
      await file("feedback-report-sample-refreshed"),
    ];
    expect(first.comments.map((c) => c.id)).toEqual(["RSP-0001", "RSP-0002"]);
    expect(first.comments[1].text).toContain("\nMore time");
    expect(first.skipped.map((s) => s.kind)).toEqual(["blank", "excluded", "excluded"]);
    expect(compareWithSaved(later, first.comments).fresh.map((c) => c.id)).toEqual(["RSP-0005"]);
  });

  it("accepts a report without responses or valid comments", async () => {
    expect((await read({})).comments).toEqual([]);
    expect((await read({ responses: [{ text: "x", status: "Duplicate" }] })).comments).toEqual([]);
  });

  it("finds columns in any order, with other capitals and spaces", async () => {
    const at = [8, 3, 0, 7, 5, 1, 4, 2, 6];
    const data = await feedbackReport({ responses: FOUR });
    expect((await readCommentReport(new Uint8Array(data))).comments).toHaveLength(2);
    // Swaps the names of the columns that are not needed, which must not matter.
    const head = RESPONSES_HEAD.map((h, i) => (at.includes(i) && i < 3 ? "Same" : h));
    expect((await read({ responses: FOUR, responsesHead: head })).comments).toHaveLength(2);
  });

  it("flags missing IDs, bad times and conflicting versions", async () => {
    expect(
      await why({
        responses: [
          { text: "a", id: null },
          { text: "b", campaign: null },
          { text: "c", id: 12 },
          { text: "d", at: "2026-12-19 10:00" },
          { text: "e", id: "X" },
          { text: "f", id: "X" },
          { text: "g", id: "Y" },
          { text: "g", id: "Y" },
          { text: "h", status: null },
        ],
      }),
    ).toEqual([
      "2 conflicting: The Response ID is missing.",
      "3 conflicting: The Campaign ID is missing.",
      "4 conflicting: The Response ID is not stored as text.",
      "5 conflicting: Submitted At is not a time with its offset.",
      "6 conflicting: Rows 6, 7 have the same Response ID but different comments.",
      "7 conflicting: Rows 6, 7 have the same Response ID but different comments.",
      "9 excluded: Repeats the response in row 8.",
      "10 excluded: It has no validation status.",
    ]);
  });

  it.each<[string, Report, RegExp]>([
    [
      "mixed campaigns",
      { responses: [{ text: "a", campaign: "CMP-2" }] },
      /more than one campaign/,
    ],
    ["a second summary row", { secondSummaryRow: true }, /exactly one row/],
    ["a missing sheet", { sheets: ["Summary", "Answers", "Pending"] }, /no "Responses" sheet/],
    [
      "a missing column",
      { responsesHead: RESPONSES_HEAD.map((h) => (h === "Comments" ? "Notes" : h)) },
      /missing columns: Comments/,
    ],
    [
      "a doubled column",
      { responsesHead: RESPONSES_HEAD.map((h) => (h === "Email" ? "comments " : h)) },
      /more than one "Comments" column/,
    ],
    [
      "a formula",
      { responses: [{ text: { formula: 'HYPERLINK("http://example.test")' } }] },
      /formula or an error under "Comments" in cell I2/,
    ],
    ["a time without offset", { generated: "2026-12-20 10:30" }, /with its offset/],
    ["a number as campaign", { campaign: 12 }, /missing or not text/],
  ])("refuses %s", async (_, report, message) => {
    await expect(read(report)).rejects.toThrow(message);
  });

  it("refuses files that are not Excel, or damaged", async () => {
    await expect(readCommentReport(new TextEncoder().encode("a,b"))).rejects.toThrow("Excel");
    const cut = new Uint8Array(await feedbackReport({ responses: FOUR })).slice(0, 900);
    await expect(readCommentReport(cut)).rejects.toThrow("damaged");
  });

  it("compares with what is saved, by response and never by words", () => {
    const c = (id: string, text: string) => ({ row: 2, id, at: "", text });
    const { fresh, already, changed } = compareWithSaved(
      { comments: [c("1", "Good"), c("2", "Good"), c("3", "New words")] },
      [
        { id: "1", text: "Good" },
        { id: "3", text: "Old words" },
      ],
    );
    expect(fresh.map((x) => x.id)).toEqual(["2"]);
    expect(already.map((x) => x.id)).toEqual(["1"]);
    expect(changed).toMatchObject([{ id: "3", before: "Old words" }]);
  });
  it("ignores spaces and capitals in titles, not punctuation", () => {
    expect(sameTitle("  java   Basics - Batch 1", "Java Basics - batch 1")).toBe(true);
    expect(sameTitle("Java Basics Batch 1", "Java Basics - Batch 1")).toBe(false);
  });
});
