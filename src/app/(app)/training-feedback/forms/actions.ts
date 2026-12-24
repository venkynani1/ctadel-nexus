"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import type { FormState } from "@/lib/utils";

const PATH = "/training-feedback/forms";

/** A person decides which training the responses belong to. Nothing is linked by itself. */
export async function linkResponses(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("training_feedback", "edit");
  const batch = z.uuid().safeParse(data.get("batch"));
  if (!batch.success) return { error: "Choose the training first." };
  const ids = z.array(z.uuid()).min(1).max(5000).safeParse(data.getAll("response"));
  if (!ids.success) return { error: "Tick at least one response." };
  const linked = await withUser(user.id, async (tx) => {
    const rows = await tx`
      update feedback_responses set batch_id = (select id from training_batches
        where id = ${batch.data} and archived_at is null)
      where id = any(${ids.data}) and batch_id is null and feedback_id is null returning batch_id`;
    if (rows[0]?.batch_id)
      await tx`select write_audit('responses_linked', 'training_batches', ${batch.data}, ${tx.json({ responses: rows.length })})`;
    return rows.filter((r) => r.batch_id).length;
  });
  if (!linked) return { error: "These responses or this training changed. Open the page again." };
  revalidatePath(PATH, "layout");
  redirect(`${PATH}/${batch.data}`);
}

/** Leaving a response out keeps it on file but out of the scores and comments. */
export async function setLeftOut(id: string, leftOut: boolean): Promise<FormState> {
  const user = await requirePermission("training_feedback", "edit");
  await withUser(
    user.id,
    (tx) =>
      tx`update feedback_responses set left_out = ${leftOut} where id = ${z.uuid().parse(id)}`,
  );
  revalidatePath(PATH, "layout");
  return undefined;
}

/** For responses linked to the wrong training. Those already in a report stay where they are. */
export async function unlinkResponses(batchId: string): Promise<FormState> {
  const user = await requirePermission("training_feedback", "edit");
  await withUser(
    user.id,
    (tx) => tx`update feedback_responses set batch_id = null
               where batch_id = ${z.uuid().parse(batchId)} and feedback_id is null`,
  );
  revalidatePath(PATH, "layout");
  redirect(PATH);
}
