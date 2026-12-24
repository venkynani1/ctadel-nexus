"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { AiError } from "@/lib/ai/client";
import { aiConnection } from "@/lib/ai/config";
import { organizeComments } from "@/lib/ai/organize-comments";
import { requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withSystem, withUser, type Tx } from "@/lib/db";
import { DocumentError, feedbackDocuments } from "@/lib/documents/feedback";
import { storeDocument } from "@/lib/documents/store";
import {
  manualForm,
  missingFields,
  reportForm,
  REQUIRED,
  type FeedbackFields,
} from "@/lib/feedback";
import { databaseMessage } from "@/lib/form-error";
import { formsFacts } from "@/lib/forms-report";
import type { FormState } from "@/lib/utils";

/** The person confirms the exact list they saw. A gap that appeared since then asks again. */
function unconfirmed(fields: FeedbackFields, data: FormData) {
  const missing = missingFields(fields);
  const seen = String(data.get("confirmed_missing") ?? "").split(",");
  return missing.filter((m) => !seen.includes(m));
}

async function save(
  tx: Tx,
  userId: string,
  fields: FeedbackFields,
  report: { comments: string[]; prepared_by: string },
  source: { mode: "manual" | "smart" | "forms"; batchId: string | null; accountId: string | null },
) {
  const preparedOn = today();
  // Make the files first: a report that does not fit the form must not leave a record behind.
  const files = await feedbackDocuments({
    course: fields.course_title,
    startDate: fields.start_date,
    endDate: fields.end_date,
    trainer: fields.trainer_name,
    participants: fields.participants,
    admin: fields.score_admin,
    material: fields.score_material,
    delivery: fields.score_trainer,
    overall: fields.score_overall,
    comments: report.comments,
    preparedBy: report.prepared_by,
    preparedOn,
  });
  const [row] = await tx`insert into training_feedback ${tx({
    ...fields,
    ...report,
    entry_mode: source.mode,
    batch_id: source.batchId,
    prepared_on: preparedOn,
    missing_fields_confirmed: missingFields(fields),
    created_by: userId,
  })} returning id`;
  for (const file of files)
    await storeDocument(tx, file, {
      kind: "training_feedback",
      course_title: fields.course_title,
      account_id: source.accountId,
      feedback_id: row.id,
      created_by: userId,
    });
  return row.id as string;
}

const messageFor = (cause: unknown) =>
  cause instanceof DocumentError ? cause.message : databaseMessage(cause);
const gaps = (missing: ReturnType<typeof missingFields>) =>
  `Missing: ${missing.map((m) => REQUIRED[m]).join(", ")}. Fill these in, or tick the box to leave them blank.`;

export async function createManual(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("training_feedback", "create");
  const parsed = manualForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { comments, prepared_by, ...fields } = parsed.data;
  const scores = [fields.score_admin, fields.score_material, fields.score_trainer];
  if (fields.score_overall === null && scores.every((s) => s !== null))
    fields.score_overall = Math.round((scores.reduce((a, b) => a + b, 0) / 3) * 10) / 10;
  const missing = missingFields(fields);
  if (missing.length && data.get("allow_missing") !== "on") return { error: gaps(missing) };
  let id: string;
  try {
    id = await withUser(user.id, (tx) =>
      save(
        tx,
        user.id,
        fields,
        { comments, prepared_by },
        { mode: "manual", batchId: null, accountId: null },
      ),
    );
  } catch (cause) {
    return { error: messageFor(cause) };
  }
  redirect(`/training-feedback/${id}`);
}

/** Every figure is read again from the chosen batch. Nothing but the two typed fields is trusted. */
export async function createSmart(
  batchId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("training_feedback", "create");
  const batch = z.uuid().parse(batchId);
  const parsed = reportForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let result: { id: string } | { error: string };
  try {
    result = await withUser(user.id, async (tx) => {
      const [b] = await tx<(FeedbackFields & { account_id: string | null })[]>`
        select course_title, trainer_name, start_date::text, end_date::text, nominated as participants,
               feedback_admin::float as score_admin, feedback_material::float as score_material,
               feedback_trainer::float as score_trainer, overall_rating::float as score_overall, account_id
        from training_batches where id = ${batch} and source = 'ctadel_metrics' and archived_at is null`;
      if (!b) return { error: "This training is no longer available. Search again." };
      const { account_id, ...fields } = b;
      if (
        unconfirmed(fields, data).length ||
        (missingFields(fields).length && data.get("allow_missing") !== "on")
      )
        return { error: gaps(missingFields(fields)) };
      return {
        id: await save(tx, user.id, fields, parsed.data, {
          mode: "smart",
          batchId: batch,
          accountId: account_id,
        }),
      };
    });
  } catch (cause) {
    return { error: messageFor(cause) };
  }
  if ("error" in result) return result;
  redirect(`/training-feedback/${result.id}`);
}

/** The scores are worked out again from the saved responses. Only comments and a name are typed. */
export async function createFromForms(
  batchId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  await requirePermission("training_feedback", "edit");
  const user = await requirePermission("training_feedback", "create");
  const batch = z.uuid().parse(batchId);
  const parsed = reportForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let result: { id: string } | { error: string };
  try {
    result = await withUser(user.id, async (tx) => {
      const facts = await formsFacts(tx, batch);
      if (!facts?.counted.length) return { error: "No response is counted for this training." };
      if (facts.version !== data.get("version"))
        return {
          error: "The responses changed while this page was open. Reload it and check them.",
        };
      const { fields, counted } = facts;
      if (
        unconfirmed(fields, data).length ||
        (missingFields(fields).length && data.get("allow_missing") !== "on")
      )
        return { error: gaps(missingFields(fields)) };
      const id = await save(tx, user.id, fields, parsed.data, {
        mode: "forms",
        batchId: batch,
        accountId: facts.accountId,
      });
      await tx`update feedback_responses set feedback_id = ${id} where id = any(${counted.map((r) => r.id)})`;
      return { id };
    });
  } catch (cause) {
    return { error: messageFor(cause) };
  }
  if ("error" in result) return result;
  redirect(`/training-feedback/${result.id}`);
}

export async function tidyComments(
  text: string,
): Promise<{ comments: string } | { error: string }> {
  const user = await requirePermission("training_feedback", "create");
  const source = z.string().max(60_000).safeParse(text);
  if (!source.success) return { error: "This text is too long. Paste it in parts." };
  if (!source.data.trim()) return { error: "Paste the comments first." };
  const connection = await aiConnection();
  if (!connection) return { error: "The AI provider is not set up yet. Edit the lines yourself." };
  const [limit] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`ai:${user.id}`}, 40, '1 hour') as ok`,
  );
  if (!limit.ok) return { error: "You have reached the hourly limit for AI. Try again later." };
  try {
    const comments = await organizeComments(connection, source.data);
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('ai_comments', 'training_feedback', null, ${tx.json({ model: connection.model })})`,
    );
    if (!comments.length) return { error: "The AI found no usable comments in this text." };
    return { comments: comments.map((c) => c.replace(/\s+/g, " ")).join("\n") };
  } catch (cause) {
    if (cause instanceof AiError) return { error: cause.message };
    throw cause;
  }
}
