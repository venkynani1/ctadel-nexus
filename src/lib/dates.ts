const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** Today's date in India as YYYY-MM-DD. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const parts = (iso: string) => iso.split("-").map(Number);

/** 2026-09-02 becomes "2 Sep 2026". */
export function shortDate(iso: string) {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "11 Aug to 1 Sep 2026". The first year is written only when it differs. */
export function dateRange(start: string | null, end: string | null) {
  if (!start && !end) return "";
  if (!start || !end) return shortDate((start ?? end)!);
  if (start === end) return shortDate(start);
  const first = shortDate(start);
  return `${start.slice(0, 4) === end.slice(0, 4) ? first.slice(0, -5) : first} to ${shortDate(end)}`;
}

/** 2026-11-23 becomes "23-11-2026", as written on the evaluation form. */
export const formDate = (iso: string) => iso.split("-").reverse().join("-");

/** A real day from a web address, or "". The 30th of February would stop a query. */
export const validDay = (v: string) =>
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v
    ? v
    : "";
