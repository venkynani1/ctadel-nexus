import { cn } from "@/lib/utils";

export type Point = { label: string; value: number | null };

const TIP =
  "pointer-events-none absolute z-10 hidden rounded bg-navy-950 px-2 py-1 text-sm whitespace-nowrap text-white group-hover:block group-focus-visible:block";

function DataTable({ data, unit }: { data: Point[]; unit: string }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-blue-600">View as table</summary>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr className="border-b border-line">
            <th className="py-1">Period</th>
            <th className="py-1 text-right">{unit}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label} className="border-b border-line">
              <td className="py-1">{d.label}</td>
              <td className="py-1 text-right tabular-nums">{d.value ?? "No data"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** The next round number at or above the largest value, so the top gridline is readable. */
export function niceMax(max: number): number {
  if (max <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 8, 10].map((s) => s * power).find((s) => s >= max)!;
}

export function ColumnChart({ data, unit }: { data: Point[]; unit: string }) {
  const max = niceMax(Math.max(...data.map((d) => d.value ?? 0)));
  return (
    <div>
      <div className="flex gap-2">
        <div
          className="flex h-44 flex-col justify-between text-right text-sm text-muted tabular-nums"
          aria-hidden
        >
          <span className="-mt-2.5">{max}</span>
          <span>{max / 2}</span>
          <span className="-mb-2.5">0</span>
        </div>
        <div className="relative h-44 flex-1">
          {["top-0", "top-1/2", "bottom-0"].map((at) => (
            <div key={at} className={cn("absolute inset-x-0 border-t border-line", at)} />
          ))}
          <ul className="absolute inset-0 flex">
            {data.map((d) => (
              <li
                key={d.label}
                tabIndex={0}
                aria-label={`${d.label}: ${d.value ?? 0} ${unit}`}
                className="group relative flex h-full flex-1 items-end justify-center hover:bg-tint-100/60"
              >
                <span
                  className="w-3/5 max-w-6 rounded-t bg-blue-600"
                  style={{ height: `${((d.value ?? 0) / max) * 100}%` }}
                />
                <span className={cn(TIP, "top-1")}>
                  {d.label}: {d.value ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-1 flex pl-6 text-center text-sm text-muted" aria-hidden>
        {data.map((d) => (
          <span key={d.label} className="flex-1">
            <span className="sm:hidden">{d.label[0]}</span>
            <span className="max-sm:hidden">{d.label}</span>
          </span>
        ))}
      </div>
      <DataTable data={data} unit={unit} />
    </div>
  );
}

/** Values are printed beside every bar, so this needs no separate table. */
export function BarList({ data }: { data: Point[] }) {
  const max = Math.max(...data.map((d) => d.value ?? 0), 1);
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.label} className="grid grid-cols-[minmax(0,2fr)_3fr_2.5rem] items-center gap-3">
          <span className="truncate" title={d.label}>
            {d.label}
          </span>
          <span className="h-3.5">
            <span
              className="block h-full rounded-r bg-blue-600"
              style={{ width: `${((d.value ?? 0) / max) * 100}%` }}
            />
          </span>
          <span className="text-right font-bold tabular-nums">{d.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Average score by month on the fixed 0 to 5 scale. A month without data breaks the line. */
export function ScoreLine({ data, unit }: { data: Point[]; unit: string }) {
  const at = (i: number, value: number) => ({
    x: ((i + 0.5) / data.length) * 100,
    y: 100 - (value / 5) * 100,
  });
  const segments = data.slice(1).flatMap((d, i) => {
    const before = data[i].value;
    return before === null || d.value === null ? [] : [{ a: at(i, before), b: at(i + 1, d.value) }];
  });
  return (
    <div>
      <div className="flex gap-2">
        <div
          className="flex h-44 flex-col justify-between text-right text-sm text-muted"
          aria-hidden
        >
          <span className="-mt-2.5">5</span>
          <span className="-mb-2.5">0</span>
        </div>
        <div className="relative h-44 flex-1 border-y border-line">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full"
            aria-hidden
          >
            {segments.map(({ a, b }) => (
              <line
                key={a.x}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className="stroke-blue-600"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {data.map((d, i) => {
            if (d.value === null) return null;
            const p = at(i, d.value);
            return (
              <span
                key={d.label}
                tabIndex={0}
                role="img"
                aria-label={`${d.label}: ${d.value}`}
                className="group absolute flex size-7 -translate-1/2 items-center justify-center"
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
              >
                <span className="size-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                <span className={cn(TIP, "top-7")}>
                  {d.label}: {d.value}
                </span>
              </span>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex pl-4 text-center text-sm text-muted" aria-hidden>
        {data.map((d) => (
          <span key={d.label} className="flex-1">
            <span className="sm:hidden">{d.label[0]}</span>
            <span className="max-sm:hidden">{d.label}</span>
          </span>
        ))}
      </div>
      <DataTable data={data} unit={unit} />
    </div>
  );
}
