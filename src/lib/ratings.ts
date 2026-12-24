import "server-only";
import type { Tx } from "./db";
import type { FeedbackFields } from "./feedback";

export type RatedTraining = FeedbackFields & { id: string; account: string | null };

/** Trainings of the CTaDel Metrics workbook that have at least one rating, newest first. */
export const ratedTrainings = (
  tx: Tx,
  {
    id = null,
    like = "%%",
    limit = 1,
    offset = 0,
  }: {
    id?: string | null;
    like?: string;
    limit?: number;
    offset?: number;
  },
) => tx<RatedTraining[]>`
  select b.id, b.course_title, b.trainer_name, b.start_date::text, b.end_date::text,
         b.nominated as participants, b.feedback_admin::float as score_admin,
         b.feedback_material::float as score_material, b.feedback_trainer::float as score_trainer,
         b.overall_rating::float as score_overall, a.name as account
  from training_batches b left join account_names a on a.id = b.account_id
  where b.source = 'ctadel_metrics' and b.archived_at is null
    and coalesce(b.overall_rating, b.feedback_admin, b.feedback_material, b.feedback_trainer) is not null
    and b.id not in (select trainings_gone_from_file())
    and (${id}::uuid is null or b.id = ${id}::uuid)
    and (${like} = '%%' or b.course_title ilike ${like} or b.trainer_name ilike ${like} or a.name ilike ${like})
  order by b.start_date desc nulls last, b.course_title, b.id limit ${limit} offset ${offset}`;
