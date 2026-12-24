import { z } from "zod";

export const PARAMETERS = [
  "Knowledge of Technology",
  "Depth of knowledge",
  "No. of Trainings conducted",
  "Communication",
  "Ability to Handle Queries",
  "Attitude",
  "Flexibility",
  "Quality of courseware, if any",
];

export type EvaluationData = {
  course: string;
  vendor: string;
  trainer: string;
  evaluatedOn: string;
  mode: "over_phone" | "in_person" | "questionnaire";
  modeDetails: string | null;
  evaluators: { name: string; email: string }[];
  ratings: { rating: string | null; remarks: string | null }[];
  overseas: boolean | null;
  available: boolean | null;
  trainerRemarks: string | null;
  vendorRemarks: string | null;
  decision: "approve" | "reject" | "hold" | null;
  reason: string | null;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep each text under ${max} characters.`)
    .default("")
    .transform((v) => v || null);
const yesNo = z.enum(["", "yes", "no"]).transform((v) => (v ? v === "yes" : null));
const rating = z.object({
  rating: z.enum(["", "5", "4", "3", "1", "NA"]).transform((v) => v || null),
  remarks: text(200),
});

const form = z
  .object({
    course: z.string().trim().min(1, "Enter the course name.").max(300),
    vendor: z.string().trim().min(1, "Enter the vendor name.").max(200),
    trainer: z.string().trim().min(1, "Enter the trainer name.").max(200),
    evaluatedOn: z.iso.date("Enter a valid date."),
    mode: z.enum(["over_phone", "in_person", "questionnaire"]),
    modeDetails: text(100),
    overseas: yesNo,
    available: yesNo,
    trainerRemarks: text(600),
    vendorRemarks: text(600),
    decision: z.enum(["", "approve", "reject", "hold"]).transform((v) => v || null),
    reason: text(200),
  })
  .refine((v) => v.decision !== "hold" || v.reason, {
    message: "Give a reason for Hold and re-evaluate.",
  });

/** Evaluator 1 is required. The others count only when both name and email are there. */
function readEvaluators(data: Record<string, unknown>) {
  const list: { name: string; email: string }[] = [];
  for (const n of [1, 2, 3]) {
    const name = String(data[`evaluator_${n}_name`] ?? "").trim();
    const email = String(data[`evaluator_${n}_email`] ?? "").trim();
    if (!name && !email && n > 1) continue;
    if (!name || name.length > 120) return { error: `Enter the name of evaluator ${n}.` };
    if (!z.email().safeParse(email).success)
      return { error: `Enter a valid email for evaluator ${n}.` };
    list.push({ name, email });
  }
  return { list };
}

/** Checks everything typed on the page. Ratings and the decision may stay blank for Word. */
export function readEvaluation(
  data: Record<string, unknown>,
): { data: EvaluationData } | { error: string } {
  const details = form.safeParse(data);
  if (!details.success) return { error: details.error.issues[0].message };
  const evaluators = readEvaluators(data);
  if ("error" in evaluators) return { error: evaluators.error! };
  const ratings: EvaluationData["ratings"] = [];
  for (let i = 1; i <= PARAMETERS.length; i++) {
    const r = rating.safeParse({ rating: data[`rating_${i}`], remarks: data[`remarks_${i}`] });
    if (!r.success) return { error: r.error.issues[0].message };
    ratings.push(r.data);
  }
  return { data: { ...details.data, evaluators: evaluators.list, ratings } };
}
