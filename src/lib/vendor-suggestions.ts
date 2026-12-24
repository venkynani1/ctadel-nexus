import type { Tx } from "./db";
import { isSimilar, keywords, shared } from "./matching";

export type VendorOption = {
  id: string;
  name: string;
  contacts: { id: string; name: string; email: string; is_primary: boolean }[];
  reasons: string[];
  score: number;
  trainers: number;
  similarDeliveries: number;
  deliveries: number;
  /** Latest quotation, preferring one for a similar course. Never estimated. */
  quote: {
    course: string;
    similar: boolean;
    rate: string | null;
    lab: string | null;
    currency: string;
  } | null;
  trainerScore: number | null;
  scoredTrainings: number;
  evaluations: { approved: number; total: number } | null;
};

type Batch = { vendor_id: string; course_title: string; status_key: string | null };
type Quote = {
  vendor_id: string;
  course_title: string;
  rate_per_hour: string | null;
  lab_cost: string | null;
  currency: string;
};

/** Every vendor that can be emailed, best match first, each with the facts behind its place. */
export async function vendorOptions(
  tx: Tx,
  requirement: { course: string; topics: string[] },
): Promise<VendorOption[]> {
  const vendors = await tx`
    select v.id, v.name, v.specializations,
           json_agg(json_build_object('id', c.id, 'name', c.name, 'email', c.email, 'is_primary', c.is_primary)
                    order by c.is_primary desc, lower(c.name)) as contacts
    from vendors v join vendor_contacts c on c.vendor_id = v.id and c.archived_at is null
    where v.archived_at is null group by v.id order by lower(v.name)`;
  const trainers = await tx`
    select vt.vendor_id, t.profile_summary from vendor_trainers vt join trainers t on t.id = vt.trainer_id
    where t.archived_at is null`;
  const batches = await tx<Batch[]>`
    select vendor_id, course_title, status_key from training_batches
    where vendor_id is not null and archived_at is null and status_key is distinct from 'cancelled'`;
  const quotes = await tx<Quote[]>`
    select vendor_id, course_title, rate_per_hour, lab_cost, currency from vendor_quotations
    where archived_at is null order by quoted_on desc nulls last, created_at desc`;
  const scores = await tx`
    select b.vendor_id, round(avg(f.score_trainer), 2)::float as score, count(*)::int as n
    from training_feedback f join training_batches b on b.id = f.batch_id
    where f.score_trainer is not null and b.vendor_id is not null group by b.vendor_id`;
  const evaluations = await tx`
    select vendor_id, count(*) filter (where decision = 'approve')::int as approved, count(*)::int as total
    from trainer_evaluations where vendor_id is not null and decision is not null group by vendor_id`;

  const wanted = keywords([requirement.course, ...requirement.topics].join(" "));
  return vendors
    .map((v) => {
      const own = batches.filter((b) => b.vendor_id === v.id);
      const similar = own.filter((b) => isSimilar(requirement.course, b.course_title));
      const skills = (v.specializations as string[]).filter((s) => shared(wanted, s).length > 0);
      const profiles = trainers.filter((t) => t.vendor_id === v.id);
      const matching = profiles.filter((t) =>
        isSimilar(requirement.course, t.profile_summary ?? ""),
      );
      const ownQuotes = quotes.filter((q) => q.vendor_id === v.id);
      const similarQuote = ownQuotes.find((q) => isSimilar(requirement.course, q.course_title));
      const quote = similarQuote ?? ownQuotes[0];
      const score = scores.find((s) => s.vendor_id === v.id);
      const evaluation = evaluations.find((e) => e.vendor_id === v.id);
      const reasons = [
        ...(similar.length
          ? [
              `Delivered ${similar.length} similar ${similar.length === 1 ? "training" : "trainings"}`,
            ]
          : []),
        ...(skills.length ? [`Specializes in ${skills.slice(0, 3).join(", ")}`] : []),
        ...(matching.length
          ? [
              `${matching.length} matching trainer ${matching.length === 1 ? "profile" : "profiles"}`,
            ]
          : []),
        ...(similarQuote ? ["Quoted for a similar course"] : []),
      ];
      return {
        id: v.id,
        name: v.name,
        contacts: v.contacts,
        reasons,
        score:
          Math.min(similar.length, 5) * 3 +
          Math.min(skills.length, 3) * 2 +
          (matching.length ? 1 : 0) +
          (similarQuote ? 1 : 0),
        trainers: profiles.length,
        similarDeliveries: similar.length,
        deliveries: own.length,
        quote: quote
          ? {
              course: quote.course_title,
              similar: Boolean(similarQuote),
              rate: quote.rate_per_hour,
              lab: quote.lab_cost,
              currency: quote.currency,
            }
          : null,
        trainerScore: score?.score ?? null,
        scoredTrainings: score?.n ?? 0,
        evaluations: evaluation ? { approved: evaluation.approved, total: evaluation.total } : null,
      };
    })
    .sort((a, b) => b.score - a.score);
}
