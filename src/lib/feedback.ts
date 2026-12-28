import { z } from "zod";

export type FeedbackFields = {
  course_title: string;
  trainer_name: string | null;
  start_date: string | null;
  end_date: string | null;
  participants: number | null;
  score_admin: number | null;
  score_material: number | null;
  score_trainer: number | null;
  score_overall: number | null;
};

/** Typed comments as they are saved. Version 0 means none were saved yet. */
export type TypedComments = { comments: string; version: number };
/** A comment from the feedback automation's report, word for word. */
export type ImportedComment = { id: string; body: string; in_report: boolean };

/** The average of the three scores, or null while one is missing. */
export function averageScore(
  f: Pick<FeedbackFields, "score_admin" | "score_material" | "score_trainer">,
) {
  const scores = [f.score_admin, f.score_material, f.score_trainer];
  if (!scores.every((s) => s !== null)) return null;
  return Math.round((scores.reduce((a, b) => a + b, 0) / 3) * 10) / 10;
}

/** One comment a line. A cell with line breaks is pasted from Excel in quotes and stays one comment. */
export const splitComments = (text: string) =>
  text
    .replace(/^"((?:[^"]|"")*\n(?:[^"]|"")*)"$/gm, (_, cell: string) =>
      cell.replace(/""/g, '"').replace(/\s*\r?\n\s*/g, " "),
    )
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[•●▪*-]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const score = (name: string) =>
  z.preprocess(
    blank,
    z.coerce
      .number({ error: `${name} must be a number from 0 to 5.` })
      .min(0, `${name} must be from 0 to 5.`)
      .max(5, `${name} must be from 0 to 5.`)
      .transform((n) => Math.round(n * 100) / 100)
      .nullable(),
  );

export const reportForm = z.object({
  comments: z
    .string()
    .max(20_000, "The comments are too long.")
    .default("")
    .transform(splitComments),
  prepared_by: z.string().trim().min(1, "Enter who prepared the report.").max(120),
});

export const manualForm = reportForm
  .extend({
    course_title: z.string().trim().min(1, "Enter the course title.").max(300),
    trainer_name: z.preprocess(blank, z.string().trim().max(200).nullable()),
    start_date: z.preprocess(blank, z.iso.date("Enter a valid start date.").nullable()),
    end_date: z.preprocess(blank, z.iso.date("Enter a valid end date.").nullable()),
    participants: z.preprocess(
      blank,
      z.coerce
        .number({ error: "Participants must be a whole number." })
        .int("Participants must be a whole number.")
        .min(0, "Participants cannot be negative.")
        .max(100_000, "Check the number of participants.")
        .nullable(),
    ),
    score_admin: score("The Training Administration score"),
    score_material: score("The Training Design and Methodology score"),
    score_trainer: score("The Trainer Delivery score"),
    score_overall: score("The overall rating"),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    message: "The end date is before the start date.",
  });
