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

type Level = "excellent" | "good" | "fair" | "low";
const levelOf = (v: number): Level =>
  v >= 4.5 ? "excellent" : v >= 4 ? "good" : v >= 3 ? "fair" : "low";

/** What a rating of each level says, in the participants' view. Each has wordings to choose from. */
const WORDS: Record<
  "score_overall" | "score_trainer" | "score_material" | "score_admin",
  Record<Level, string[]>
> = {
  score_overall: {
    excellent: [
      "Overall, participants found the training excellent.",
      "Participants were very satisfied with the training as a whole.",
      "Overall, the training was very well received by the participants.",
    ],
    good: [
      "Overall, participants found the training good.",
      "Participants were satisfied with the training as a whole.",
      "Overall, the training was well received by the participants.",
    ],
    fair: ["Overall, participants found the training satisfactory."],
    low: ["Overall, the training did not meet the participants' expectations."],
  },
  score_trainer: {
    excellent: [
      "The trainer's delivery was excellent.",
      "Participants were very happy with the way the trainer delivered the sessions.",
      "Participants thought very highly of the trainer's delivery.",
    ],
    good: [
      "The trainer's delivery was good.",
      "Participants were happy with the way the trainer delivered the sessions.",
      "Participants liked the trainer's delivery.",
    ],
    fair: ["The trainer's delivery was satisfactory, with room to improve."],
    low: ["Participants expected better delivery from the trainer."],
  },
  score_material: {
    excellent: [
      "The training design and methodology were excellent.",
      "Participants were very happy with how the training was designed.",
      "Participants thought very highly of the training design and methodology.",
    ],
    good: [
      "The training design and methodology were good.",
      "Participants were happy with how the training was designed.",
      "Participants liked the training design and methodology.",
    ],
    fair: ["The training design and methodology were satisfactory, with room to improve."],
    low: ["Participants expected a better training design and methodology."],
  },
  score_admin: {
    excellent: [
      "The training was very well organised.",
      "Participants were very happy with the training administration.",
      "The training administration was excellent.",
    ],
    good: [
      "The training was well organised.",
      "Participants were happy with the training administration.",
      "The training administration was good.",
    ],
    fair: ["The training administration was satisfactory, with room to improve."],
    low: ["Participants expected better training administration."],
  },
};

/**
 * Comments from the participants' point of view that say no more than the ratings do. Details and
 * quotes are never made up, because readers take this box as what participants really said.
 */
export function commentsFromRatings(f: FeedbackFields): string[] {
  // The same training always reads the same, while different trainings vary.
  const pick = [...f.course_title].reduce((n, c) => n + c.codePointAt(0)!, 0);
  return (["score_overall", "score_trainer", "score_material", "score_admin"] as const).flatMap(
    (key, i) => {
      const value = f[key];
      if (value === null) return [];
      const options = WORDS[key][levelOf(value)];
      return [options[(pick + i) % options.length]];
    },
  );
}
