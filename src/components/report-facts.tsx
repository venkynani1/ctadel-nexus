import { dateRange } from "@/lib/dates";
import type { FeedbackFields } from "@/lib/feedback";

/** The figures exactly as they go on the feedback form. */
export function ReportFacts({ f }: { f: FeedbackFields }) {
  const facts: [string, string | number | null][] = [
    ["Course title", f.course_title],
    ["Course dates", dateRange(f.start_date, f.end_date) || null],
    ["Trainer", f.trainer_name],
    ["Participants", f.participants],
    ["Training Administration", f.score_admin],
    ["Training Design and Methodology", f.score_material],
    ["Trainer Delivery", f.score_trainer],
    ["Overall rating", f.score_overall],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted">{label}</dt>
          <dd className={value === null ? "font-bold text-bad" : ""}>{value ?? "Missing"}</dd>
        </div>
      ))}
    </dl>
  );
}
