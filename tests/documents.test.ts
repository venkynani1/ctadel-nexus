import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { dateRange } from "@/lib/dates";
import { feedbackTrend } from "@/lib/dashboard";
import { evaluationDocx } from "@/lib/documents/evaluation";
import { feedbackDocuments, score, type FeedbackData } from "@/lib/documents/feedback";
import { fileName, templateFile } from "@/lib/documents/template";
import { readEvaluation, type EvaluationData } from "@/lib/evaluation";
import { averageScore, commentsFromRatings, manualForm, splitComments } from "@/lib/feedback";
import { ratedTrainings } from "@/lib/ratings";
import { applyImport, planImport } from "@/lib/workbook-import";
import { parseMetricsWorkbook } from "@/lib/metrics-workbook";
import { readSource } from "@/lib/source-file";
import { actAs, actAsOwner, addUser, inTransaction, sql } from "./db";
import { metricsWorkbook, type Course } from "./metrics-fixture";

afterAll(() => sql.end());

const feedback: FeedbackData = {
  course: "Kafka & Streams <Batch 2>",
  startDate: "2026-08-11",
  endDate: "2026-09-01",
  trainer: "Sample Trainer",
  participants: 31,
  admin: 4.8,
  material: 4.75,
  delivery: 5,
  overall: 4.8,
  comments: ["The labs were useful.", "More time for questions would help."],
  preparedBy: "Asha Rao",
  preparedOn: "2026-09-02",
};
const evaluation: EvaluationData = {
  course: "Kafka",
  vendor: "Sample Vendor",
  trainer: "Sample Trainer",
  evaluatedOn: "2026-12-24",
  mode: "over_phone",
  modeDetails: null,
  evaluators: [{ name: "Asha", email: "asha@example.test" }],
  ratings: [],
  overseas: null,
  available: null,
  trainerRemarks: null,
  vendorRemarks: null,
  decision: null,
  reason: null,
};
const parts = (docx: Uint8Array) => unzipSync(new Uint8Array(docx));
const documentXml = (docx: Uint8Array) => strFromU8(parts(docx)["word/document.xml"]);
const words = (xml: string) => xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");

describe("Word forms", () => {
  it("change only the text, and keep every other part of the original", async () => {
    for (const [name, made] of [
      ["trainer-evaluation.docx", (await evaluationDocx(evaluation)).data],
      ["training-feedback.docx", (await feedbackDocuments(feedback))[0].data],
    ] as const) {
      const before = parts(await templateFile(name));
      const after = parts(made);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      for (const part of Object.keys(before))
        if (!["word/document.xml", "docProps/core.xml"].includes(part))
          expect(Buffer.from(after[part]).equals(Buffer.from(before[part])), part).toBe(true);
      expect(documentXml(made)).not.toContain("{{");
      expect(strFromU8(after["docProps/core.xml"])).not.toContain("{{");
    }
  });

  it("evaluation: blank ratings, chosen mode marked, one row for each evaluator", async () => {
    const { data, name } = await evaluationDocx({
      ...evaluation,
      evaluators: [
        { name: "Asha", email: "asha@example.test" },
        { name: "Ben", email: "ben@example.test" },
        { name: "Chitra", email: "chitra@example.test" },
      ],
    });
    expect(name).toBe("Kafka_Sample Trainer_Sample Vendor_FeedbackForm.docx");
    const xml = documentXml(data);
    const text = words(xml);
    for (const t of ["Course: Kafka", "24-12-2026", "Asha, asha@", "Ben, ben@", "Chitra, chitra@"])
      expect(text).toContain(t);
    const marked = [
      ...xml.matchAll(/yellow"\/>(?:(?!<\/w:rPr><\/w:pPr>|<w:t[ >]).)*<w:t[^>]*>([^<]*)</g),
    ];
    expect(marked.map((m) => m[1]).join("")).toMatch(/^m\s+Over\s+phone$/);
  });

  it("evaluation: a recorded result fills the ratings and marks the decision", async () => {
    const { data } = await evaluationDocx({
      ...evaluation,
      ratings: [{ rating: "5", remarks: "Clear answers" }],
      decision: "hold",
      reason: "Needs a second call",
    });
    const xml = documentXml(data);
    expect(words(xml)).toContain("Clear answers");
    expect(words(xml)).toContain("Needs a second call");
    expect(xml).toMatch(/yellow"\/>(?:(?!<w:t[ >]).)*<w:t[^>]*>\s*Hold and re-evaluate/);
  });

  it("feedback: Word and PDF hold the same facts", async () => {
    const [word, pdf] = await feedbackDocuments(feedback);
    expect(word.name).toBe("Kafka & Streams Batch 2_FeedbackForm.docx");
    expect(pdf.name).toBe("Kafka & Streams Batch 2_FeedbackForm.pdf");
    const inWord = (await readSource(word.data, word.name)).text;
    const inPdf = (await readSource(pdf.data, pdf.name)).text.replace(/\s+/g, " ");
    for (const t of [
      "Kafka & Streams <Batch 2>",
      "11 Aug to 1 Sep 2026",
      "Sample Trainer",
      "4.75",
      "5.0",
      "Asha Rao",
      "2 Sep 2026",
      "The labs were useful.",
      "More time for questions would help.",
    ]) {
      expect(inPdf).toContain(t);
      expect(documentXml(word.data)).toContain(
        t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"),
      );
    }
    expect(inWord).toContain("Kafka & Streams <Batch 2>");
    // Word keeps a second copy of each text box for older versions. Both must match.
    expect(documentXml(word.data).split("The labs were useful.").length).toBe(3);
  });

  it("feedback: the comment box grows, and too much text is refused instead of cut", async () => {
    const [long] = await feedbackDocuments({ ...feedback, comments: Array(25).fill("Good.") });
    expect(
      Math.max(
        ...[...documentXml(long.data).matchAll(/height:([\d.]+)pt/g)].map((m) => Number(m[1])),
      ),
    ).toBeGreaterThan(168);
    await expect(
      feedbackDocuments({ ...feedback, comments: Array(60).fill("Good.") }),
    ).rejects.toThrow(/lines too long for the one-page form/);
    await expect(feedbackDocuments({ ...feedback, comments: ["Great 👍"] })).rejects.toThrow("👍");
  });

  it("formats scores, dates and file names", () => {
    expect([5, 4.75, 4.8, null].map(score)).toEqual(["5.0", "4.75", "4.8", ""]);
    expect(dateRange("2025-12-22", "2026-01-25")).toBe("22 Dec 2025 to 25 Jan 2026");
    expect(dateRange("2026-03-05", "2026-03-05")).toBe("5 Mar 2026");
    expect(fileName(['A/B: "C"?', "D."], "x.docx")).toBe("A B C_D_x.docx");
  });
});

describe("feedback form", () => {
  const form = {
    course_title: "Kafka",
    prepared_by: "Asha",
    trainer_name: "",
    start_date: "",
    end_date: "",
    participants: "",
    score_admin: "",
    score_material: "",
    score_trainer: "",
    score_overall: "",
  };
  it("keeps blanks blank, and averages only three known scores", () => {
    const v = manualForm.parse(form);
    expect(v.participants).toBeNull();
    expect(averageScore(v)).toBeNull();
    expect(averageScore({ score_admin: 4, score_material: 4.5, score_trainer: 5 })).toBe(4.5);
  });
  it("writes comments that only repeat the ratings", () => {
    const none = manualForm.parse(form);
    expect(commentsFromRatings(none)).toEqual([]);
    const rated = { ...none, score_overall: 4.4, score_admin: 4.75, score_trainer: 5 };
    expect(commentsFromRatings({ ...rated, score_material: 3.5 })).toEqual([
      "Participants rated the training 4.4 out of 5 overall.",
      "Participants rated the trainer's delivery 5.0 out of 5.",
      "Participants rated the training administration 4.75 out of 5.",
      "Participants rated the training design and methodology 3.5 out of 5.",
      "Area to improve: the training design and methodology, which has the lowest rating.",
    ]);
    const level = { ...none, score_admin: 4.8, score_material: 4.8, score_trainer: 4.8 };
    expect(commentsFromRatings(level)).toEqual([
      "The trainer's delivery, the training design and the administration were each rated 4.8 out of 5.",
    ]);
  });
  it("refuses impossible values", () => {
    for (const bad of [
      { score_admin: "6" },
      { score_admin: "good" },
      { participants: "2.5" },
      { start_date: "2026-02-02", end_date: "2026-02-01" },
    ])
      expect(manualForm.safeParse({ ...form, ...bad }).success).toBe(false);
  });
  it("splits pasted lines without their bullets", () =>
    expect(splitComments("• One\r\n\n2. Two\n- Three\n-4 degrees")).toEqual([
      "One",
      "Two",
      "Three",
      "-4 degrees",
    ]));
});

describe("Metrics workbook", () => {
  const parse = async (courses: Course[]) => parseMetricsWorkbook(await metricsWorkbook(courses));

  it("reads both Status columns apart, and turns doubtful values into notes", async () => {
    const { rows } = await parse([
      { title: "Fine" },
      {
        title: "Odd",
        nominated: "65 (Client)",
        status: "Client",
        scores: ["NA", null, 9, 4],
        end: "2026-08-01",
      },
    ]);
    expect(rows[0].batch).toMatchObject({
      source_status: "Completed",
      status_key: "completed",
      nominated: 31,
      feedback_material: 4.75,
      date_quality: "exact",
      source_notes: [],
    });
    expect(rows[0].cells["Status (2)"]).toBe("2026-09-03");
    expect(rows[1].batch).toMatchObject({
      nominated: null,
      status_key: null,
      feedback_admin: null,
      feedback_trainer: null,
      date_quality: "suspect",
    });
    expect(rows[1].batch.source_notes.join()).toMatch(/65 \(Client\).*"9"/);
  });

  it("refuses a sheet with a missing column", async () =>
    expect(
      parseMetricsWorkbook(await metricsWorkbook([{ title: "A" }], "Course_Title")),
    ).rejects.toThrow("missing columns: Course_Title"));

  it("adds, updates, keeps and never deletes across uploads", () =>
    inTransaction(async (tx) => {
      const user = await addUser(tx, "super_admin");
      await actAs(tx, user);
      const [{ id: workbook }] = await tx`
        insert into master_workbooks (kind, name) values ('ctadel_metrics', 'x')
        on conflict (kind) do update set name = excluded.name returning id`;
      await actAsOwner(tx);
      await tx`update source_records set workbook_id = (select id from master_workbooks where kind = 'requirement_status')`;
      await actAs(tx, user);
      let n = 1000;
      const upload = async (courses: Course[]) => {
        const plan = await planImport(tx, workbook, await parse(courses));
        const [v] =
          await tx`insert into workbook_versions ${tx({ workbook_id: workbook, version_no: ++n, file_name: "m.xlsx", storage_path: `t/${n}`, sha256: String(n), size_bytes: 1 })} returning id`;
        await applyImport(tx, workbook, v.id, plan.changes, "ctadel_metrics");
        return plan.summary;
      };
      const mine =
        () => tx`select b.id, b.course_title, b.start_date::text as start, b.nominated from training_batches b
                            join source_records r on r.batch_id = b.id where r.workbook_id = ${workbook} order by 2, 3`;

      const a = { title: "Java - Batch 1" };
      const b = { title: "Java - Batch 2", start: "2026-08-20" };
      const same1 = { title: "Kafka", start: "2026-03-01", end: "2026-03-02" };
      const same2 = { title: "Kafka", start: "2026-05-01", end: "2026-05-02" };
      expect(await upload([a, b, same1, same2])).toMatchObject({ new: 4, modified: 0 });
      const first = await mine();
      // Same file again, in another order: rows are not recognised by position.
      expect(await upload([same2, b, a, same1])).toMatchObject({
        new: 0,
        modified: 0,
        unchanged: 4,
        possible_deletion: 0,
      });

      // One corrected start date, one changed count, one row gone, one new.
      expect(
        await upload([
          { ...a, start: "2026-08-12" },
          { ...same1, nominated: 40 },
          same2,
          { title: "Go" },
        ]),
      ).toMatchObject({ new: 1, modified: 2, unchanged: 1, possible_deletion: 1 });
      const after = await mine();
      expect(after).toHaveLength(5);
      const find = (t: string, i = 0) => after.filter((r) => r.course_title === t)[i];
      expect(find("Java - Batch 1")).toMatchObject({ id: first[0].id, start: "2026-08-12" });
      expect(find("Kafka")).toMatchObject({ nominated: 40 });
      expect(find("Java - Batch 2")).toBeTruthy();

      // Two rows nobody can tell apart are left out, and the record behind them is not called missing.
      expect(await upload([a, a, same1, same2, b, { title: "Go" }])).toMatchObject({
        ambiguous: 2,
      });
      expect(await mine()).toHaveLength(5);
    }));

  it("lists only trainings with a rating, and averages them by month", () =>
    inTransaction(async (tx) => {
      const day = { start_date: "2031-05-01", end_date: "2031-05-02", date_quality: "exact" };
      await tx`insert into training_batches ${tx([
        { ...day, course_title: "Okapi A", overall_rating: 4, source: "ctadel_metrics" },
        { ...day, course_title: "Okapi B", overall_rating: 5, source: "ctadel_metrics" },
        { ...day, course_title: "Okapi C", overall_rating: null, source: "ctadel_metrics" },
      ])}`;
      const rated = await ratedTrainings(tx, { like: "%okapi%", limit: 9 });
      expect(rated.map((r) => r.course_title)).toEqual(["Okapi A", "Okapi B"]);
      expect((await feedbackTrend(tx, 2031))[4].value).toBe(4.5);
    }));
});

describe("evaluation form", () => {
  const typed = {
    course: "Kafka",
    vendor: "V",
    trainer: "T",
    evaluatedOn: "2026-12-24",
    mode: "over_phone",
    overseas: "",
    available: "yes",
    decision: "",
    evaluator_1_name: "Asha",
    evaluator_1_email: "asha@example.test",
    ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`rating_${i + 1}`, ""])),
  };
  it("reads what was typed and leaves the rest blank", () =>
    expect(readEvaluation(typed)).toMatchObject({
      data: { available: true, overseas: null, decision: null, evaluators: [{ name: "Asha" }] },
    }));
  it("asks for what is missing", () => {
    expect(readEvaluation({ ...typed, decision: "hold" })).toEqual({
      error: "Give a reason for Hold and re-evaluate.",
    });
    expect(readEvaluation({ ...typed, evaluator_2_name: "Ben" })).toEqual({
      error: "Enter a valid email for evaluator 2.",
    });
  });
});
