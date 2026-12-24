"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser, type Tx } from "@/lib/db";
import { evaluationDocx, PARAMETERS, type EvaluationData } from "@/lib/documents/evaluation";
import { storeDocument } from "@/lib/documents/store";
import { databaseMessage } from "@/lib/form-error";
import type { FormState } from "@/lib/utils";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep each text under ${max} characters.`)
    .transform((v) => v || null);

const details = z
  .object({
    course_title: z.string().trim().min(1, "Enter the course name.").max(300),
    vendor_name: z.string().trim().min(1, "Enter the vendor name.").max(200),
    trainer_name: z.string().trim().min(1, "Enter the trainer name.").max(200),
    evaluated_on: z.iso.date("Enter a valid date."),
    mode: z.enum(["over_phone", "in_person", "questionnaire"]),
    mode_details: text(100),
  })
  .transform((v) => ({ ...v, mode_details: v.mode === "questionnaire" ? v.mode_details : null }));

/** Evaluator 1 is required. The others count only when both name and email are there. */
function readEvaluators(
  data: FormData,
): { list: { name: string; email: string }[] } | { error: string } {
  const list: { name: string; email: string }[] = [];
  for (const n of [1, 2, 3]) {
    const name = String(data.get(`evaluator_${n}_name`) ?? "").trim();
    const email = String(data.get(`evaluator_${n}_email`) ?? "").trim();
    if (!name && !email && n > 1) continue;
    if (!name || name.length > 120) return { error: `Enter the name of evaluator ${n}.` };
    if (!z.email().safeParse(email).success)
      return { error: `Enter a valid email for evaluator ${n}.` };
    list.push({ name, email });
  }
  return { list };
}

async function load(tx: Tx, id: string) {
  const [e] = await tx`
    select *, evaluated_on::text as day from trainer_evaluations where id = ${id}`;
  if (!e) return null;
  const evaluators = await tx<{ name: string; email: string }[]>`
    select name, email from evaluation_evaluators where evaluation_id = ${id} order by position`;
  const ratings = await tx`
    select parameter_no, rating, remarks from evaluation_ratings where evaluation_id = ${id}`;
  const data: EvaluationData = {
    course: e.course_title,
    vendor: e.vendor_name,
    trainer: e.trainer_name,
    evaluatedOn: e.day,
    mode: e.mode,
    modeDetails: e.mode_details,
    evaluators: [...evaluators],
    ratings: PARAMETERS.map((_, i) => {
      const r = ratings.find((x) => x.parameter_no === i + 1);
      return { rating: r?.rating ?? null, remarks: r?.remarks ?? null };
    }),
    overseas: e.delivered_overseas,
    available: e.available_on_dates,
    trainerRemarks: e.trainer_remarks,
    vendorRemarks: e.vendor_remarks,
    decision: e.decision,
    reason: e.decision_reason,
  };
  return { data, vendorId: e.vendor_id as string | null, trainerId: e.trainer_id as string | null };
}

async function makeDocument(tx: Tx, id: string, userId: string) {
  const e = (await load(tx, id))!;
  await storeDocument(tx, await evaluationDocx(e.data), {
    kind: "trainer_evaluation",
    course_title: e.data.course,
    vendor_id: e.vendorId,
    trainer_id: e.trainerId,
    evaluation_id: id,
    created_by: userId,
  });
}

export async function createEvaluation(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("trainer_evaluation", "create");
  const parsed = details.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const evaluators = readEvaluators(data);
  if ("error" in evaluators) return evaluators;
  let id: string;
  try {
    id = await withUser(user.id, async (tx) => {
      // Links to the vendor and trainer only when the names match records on file.
      const [vendor] = await tx`
        select id from vendors where lower(name) = lower(${parsed.data.vendor_name})
        union all select vendor_id from vendor_aliases where lower(alias) = lower(${parsed.data.vendor_name}) limit 1`;
      const trainers = vendor
        ? await tx`select t.id from trainers t join vendor_trainers v on v.trainer_id = t.id
                   where v.vendor_id = ${vendor.id} and lower(t.full_name) = lower(${parsed.data.trainer_name})`
        : [];
      const [row] = await tx`insert into trainer_evaluations ${tx({
        ...parsed.data,
        vendor_id: vendor?.id ?? null,
        trainer_id: trainers.length === 1 ? trainers[0].id : null,
        created_by: user.id,
      })} returning id`;
      await tx`insert into evaluation_evaluators ${tx(
        evaluators.list.map((e, i) => ({ evaluation_id: row.id, position: i + 1, ...e })),
      )}`;
      await makeDocument(tx, row.id, user.id);
      return row.id as string;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  redirect(`/trainer-evaluation/${id}`);
}

const yesNo = z.enum(["", "yes", "no"]).transform((v) => (v ? v === "yes" : null));
const result = z
  .object({
    delivered_overseas: yesNo,
    available_on_dates: yesNo,
    trainer_remarks: text(600),
    vendor_remarks: text(600),
    decision: z.enum(["", "approve", "reject", "hold"]).transform((v) => v || null),
    decision_reason: text(200),
  })
  .refine((v) => v.decision !== "hold" || v.decision_reason, {
    message: "Give a reason for Hold and re-evaluate.",
  });
const rating = z.object({
  rating: z.enum(["", "5", "4", "3", "1", "NA"]).transform((v) => v || null),
  remarks: text(200),
});

/** Records what the evaluators decided and makes a filled-in copy of the form. */
export async function saveResult(
  evaluationId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("trainer_evaluation", "edit");
  const id = z.uuid().parse(evaluationId);
  const parsed = result.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const ratings: {
    evaluation_id: string;
    parameter_no: number;
    rating: string | null;
    remarks: string | null;
  }[] = [];
  for (let i = 1; i <= PARAMETERS.length; i++) {
    const r = rating.safeParse({
      rating: data.get(`rating_${i}`),
      remarks: data.get(`remarks_${i}`),
    });
    if (!r.success) return { error: r.error.issues[0].message };
    ratings.push({ evaluation_id: id, parameter_no: i, ...r.data });
  }
  try {
    const saved = await withUser(user.id, async (tx) => {
      const changed =
        await tx`update trainer_evaluations set ${tx(parsed.data)} where id = ${id} returning id`;
      if (!changed.length) return false;
      await tx`insert into evaluation_ratings ${tx(ratings)}
               on conflict (evaluation_id, parameter_no)
               do update set rating = excluded.rating, remarks = excluded.remarks`;
      await makeDocument(tx, id, user.id);
      return true;
    });
    if (!saved) return { error: "This evaluation is no longer available." };
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  revalidatePath(`/trainer-evaluation/${id}`);
  return { success: "Result saved. A filled-in form is ready to download." };
}
