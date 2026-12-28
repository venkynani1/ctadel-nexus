import { z } from "zod";
import { today } from "../dates";
import { averageScore, manualForm, reportForm, type FeedbackFields } from "../feedback";
import { DocumentError } from "./error";
import { feedbackDocuments } from "./feedback";

const formats = z.enum(["docx", "pdf"]);
const read = <T extends z.ZodType>(schema: T, form: unknown): z.infer<T> => {
  const parsed = schema.safeParse(form);
  if (!parsed.success) throw new DocumentError(parsed.error.issues[0].message);
  return parsed.data;
};

/**
 * `training` holds the figures of a chosen training and `imported` its uploaded comments, both read
 * again from the server just before.
 */
export async function makeFeedback(
  form: Record<string, unknown>,
  training: FeedbackFields | null,
  imported: string[] = [],
) {
  let fields: FeedbackFields;
  if (form.training) {
    if (!training) throw new DocumentError("This training is no longer in the workbook.");
    fields = training;
  } else {
    const typed = read(manualForm, form);
    fields = { ...typed, score_overall: typed.score_overall ?? averageScore(typed) };
  }
  const { comments, prepared_by } = read(reportForm, form);
  const format = read(formats, form.format);
  const [file] = await feedbackDocuments(
    {
      course: fields.course_title,
      startDate: fields.start_date,
      endDate: fields.end_date,
      trainer: fields.trainer_name,
      participants: fields.participants,
      admin: fields.score_admin,
      material: fields.score_material,
      delivery: fields.score_trainer,
      overall: fields.score_overall,
      comments: [...comments, ...imported],
      preparedBy: prepared_by,
      preparedOn: today(),
    },
    [format],
  );
  return file;
}
