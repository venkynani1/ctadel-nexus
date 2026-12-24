import { z } from "zod";
import { today } from "@/lib/dates";
import { DocumentError } from "@/lib/documents/error";
import { feedbackDocuments } from "@/lib/documents/feedback";
import { sendFile } from "@/lib/documents/send";
import { averageScore, manualForm, reportForm, type FeedbackFields } from "@/lib/feedback";
import { ratedTrainings } from "@/lib/ratings";

const formats = z.enum(["docx", "pdf"]);
const read = <T extends z.ZodType>(schema: T, form: unknown): z.infer<T> => {
  const parsed = schema.safeParse(form);
  if (!parsed.success) throw new DocumentError(parsed.error.issues[0].message);
  return parsed.data;
};

/** The figures of a chosen training are read again here. Only the comments and a name are typed. */
export const POST = (request: Request) =>
  sendFile(request, ["training_feedback", "create"], async (tx, form) => {
    let fields: FeedbackFields;
    if (form.training) {
      const [found] = await ratedTrainings(tx, { id: z.uuid().parse(form.training) });
      if (!found) throw new DocumentError("This training is no longer in the workbook.");
      fields = found;
    } else {
      const typed = read(manualForm, form);
      fields = { ...typed, score_overall: typed.score_overall ?? averageScore(typed) };
    }
    const { comments, prepared_by } = read(reportForm, form);
    const [docx, pdf] = await feedbackDocuments({
      course: fields.course_title,
      startDate: fields.start_date,
      endDate: fields.end_date,
      trainer: fields.trainer_name,
      participants: fields.participants,
      admin: fields.score_admin,
      material: fields.score_material,
      delivery: fields.score_trainer,
      overall: fields.score_overall,
      comments,
      preparedBy: prepared_by,
      preparedOn: today(),
    });
    return formats.parse(form.format) === "pdf" ? pdf : docx;
  });
