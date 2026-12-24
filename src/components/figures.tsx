import type { Totals } from "@/lib/reports/figures";

/** The headline numbers of a report, the same on the dashboard and above the downloads. */
export function Figures({ totals }: { totals: Totals }) {
  const figures = [
    ["Total trainings", totals.total],
    ["Completed", totals.completed],
    ["On Going / Scheduled", totals.ongoing + totals.scheduled],
    ["WIP", totals.wip],
    ["Cancelled", totals.cancelled],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
      {figures.map(([label, value]) => (
        <div
          key={label}
          className="flex flex-col-reverse justify-end bg-white px-5 py-4 first:col-span-2 lg:first:col-span-1"
        >
          <dt className="text-muted">{label}</dt>
          <dd className="text-3xl font-bold text-navy-800">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
