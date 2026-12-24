import "server-only";
import { formDate } from "../dates";
import { fileName, fillDocx, fill, repeat } from "./template";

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

/** The original form marks a choice with a yellow highlight, so the generated one does too. */
const mark = (chosen: boolean) => (chosen ? "yellow" : "none");

export async function evaluationDocx(d: EvaluationData) {
  const values: Record<string, string> = {
    course: d.course,
    vendor: d.vendor,
    trainer: d.trainer,
    evaluated_on: formDate(d.evaluatedOn),
    details: d.modeDetails ? ` ${d.modeDetails}` : "",
    h_over_phone: mark(d.mode === "over_phone"),
    h_in_person: mark(d.mode === "in_person"),
    h_questionnaire: mark(d.mode === "questionnaire"),
    h_overseas_yes: mark(d.overseas === true),
    h_overseas_no: mark(d.overseas === false),
    h_available_yes: mark(d.available === true),
    h_available_no: mark(d.available === false),
    h_approve: mark(d.decision === "approve"),
    h_reject: mark(d.decision === "reject"),
    h_hold: mark(d.decision === "hold"),
    reason: d.reason ?? "",
    trainer_remarks: d.trainerRemarks ?? "",
    vendor_remarks: d.vendorRemarks ?? "",
  };
  PARAMETERS.forEach((_, i) => {
    values[`r${i + 1}`] = d.ratings[i]?.rating ?? "";
    values[`remark${i + 1}`] = d.ratings[i]?.remarks ?? "";
  });
  const data = await fillDocx("trainer-evaluation.docx", (xml) =>
    fill(
      repeat(
        xml,
        "w:tr",
        "evaluator",
        d.evaluators.map((e, i) => ({ no: String(i + 1), evaluator: `${e.name}, ${e.email}` })),
      ),
      values,
    ),
  );
  return { data, name: fileName([d.course, d.trainer, d.vendor], "FeedbackForm.docx") };
}
