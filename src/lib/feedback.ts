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

/** The average of the three scores, or null while one is missing. */
export function averageScore(
  f: Pick<FeedbackFields, "score_admin" | "score_material" | "score_trainer">,
) {
  const scores = [f.score_admin, f.score_material, f.score_trainer];
  if (!scores.every((s) => s !== null)) return null;
  return Math.round((scores.reduce((a, b) => a + b, 0) / 3) * 10) / 10;
}

export const splitComments = (text: string) =>
  text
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

const AREAS = [
  ["score_trainer", "the trainer's delivery"],
  ["score_material", "the training design and methodology"],
  ["score_admin", "the training administration"],
] as const;
const outOf5 = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Comment lines that only say what the ratings say. Nobody's words are made up. */
export function commentsFromRatings(f: FeedbackFields): string[] {
  const areas = AREAS.flatMap(([key, name]) => {
    const value = f[key];
    return value === null ? [] : [{ name, value }];
  }).sort((a, b) => b.value - a.value);
  const best = areas[0];
  const lowest = areas.at(-1);
  const lines: string[] = [];
  if (f.score_overall !== null)
    lines.push(`Participants rated the training ${outOf5(f.score_overall)} out of 5 overall.`);
  if (areas.length === 3 && best.value === lowest!.value)
    lines.push(
      `The trainer's delivery, the training design and the administration were each rated ${outOf5(best.value)} out of 5.`,
    );
  else
    for (const { name, value } of areas)
      lines.push(`Participants rated ${name} ${outOf5(value)} out of 5.`);
  if (lowest && lowest.value < 4)
    lines.push(`Area to improve: ${lowest.name}, which has the lowest rating.`);
  return lines;
}
