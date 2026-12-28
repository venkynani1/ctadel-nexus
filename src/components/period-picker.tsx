import { navigate } from "@/client/router";
import { SelectField, useHydrated } from "./ui/form";

/** Month and year. The figures below follow at once. */
export function PeriodPicker({
  months,
  years,
  month,
  year,
  loading,
}: {
  months: string[];
  years: number[];
  month: number | null;
  year: number;
  loading: boolean;
}) {
  const ready = useHydrated();
  const go = (m: number | null, y: number) =>
    navigate(`/training-reports?month=${m ?? "all"}&year=${y}`);
  return (
    <fieldset
      disabled={!ready || loading}
      aria-busy={loading}
      className="mb-5 grid max-w-md grid-cols-2 gap-4"
    >
      <SelectField
        label="Month"
        value={month ?? "all"}
        onChange={(e) => go(Number(e.target.value) || null, year)}
      >
        {months.map((name, i) => (
          <option key={name} value={i + 1}>
            {name}
          </option>
        ))}
        <option value="all">Whole year</option>
      </SelectField>
      <SelectField label="Year" value={year} onChange={(e) => go(month, Number(e.target.value))}>
        {years.map((y) => (
          <option key={y}>{y}</option>
        ))}
      </SelectField>
    </fieldset>
  );
}
