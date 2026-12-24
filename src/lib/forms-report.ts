import "server-only";
import { createHash } from "node:crypto";
import type { Tx } from "./db";
import type { FeedbackFields } from "./feedback";
import { averages, type Answers } from "./microsoft/forms";

export type LinkedResponse = {
  id: string;
  answers: Answers;
  submitted_at: Date | null;
  left_out: boolean;
  feedback_id: string | null;
};

/** Everything a Forms report says about one batch, worked out from the saved responses. */
export async function formsFacts(tx: Tx, batchId: string) {
  const [batch] = await tx`
    select course_title, trainer_name, start_date::text, end_date::text, nominated as participants, account_id
    from training_batches where id = ${batchId} and archived_at is null`;
  const responses = await tx<LinkedResponse[]>`
    select id, answers, submitted_at, left_out, feedback_id from feedback_responses
    where batch_id = ${batchId} order by submitted_at desc nulls last, id`;
  if (!batch || !responses.length) return null;
  const { account_id, ...details } = batch;
  const counted = responses.filter((r) => !r.left_out);
  return {
    fields: { ...details, ...averages(counted.map((r) => r.answers)) } as FeedbackFields,
    accountId: account_id as string | null,
    responses,
    counted,
    /** Changes when the counted responses do, so nobody signs off figures they have not seen. */
    version: createHash("sha256")
      .update(JSON.stringify([batch, counted.map((r) => [r.id, r.answers])]))
      .digest("hex")
      .slice(0, 32),
  };
}
