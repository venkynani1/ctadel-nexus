import { createHash } from "node:crypto";
import { keywords } from "../matching";
import type { ReportRow } from "./figures";

type Dated = ReportRow & { start: string; end: string };
const flat = (v: string | null) => (v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const place = (r: ReportRow) => `sheet ${r.sheet ?? "unknown"}, row ${r.row ?? "unknown"}`;
const batchNumber = (r: ReportRow) => /\bbatch\s*[-#]?\s*(\d+)/i.exec(r.title)?.[1];
const people = (r: ReportRow) => new Set(flat(r.trainer).match(/[a-z]{3,}/g) ?? []);
const common = (a: Set<string>, b: Set<string>) => [...a].filter((x) => b.has(x)).length;

// Half of the team's titles share these words, so they say nothing about two rows being one.
const COMMON = new Set(["ai", "gen", "genai", "agentic", "webinar"]);
const topic = (r: ReportRow) => new Set([...keywords(r.title)].filter((w) => !COMMON.has(w)));

/** Same dates, title, trainer and place on one sheet, or the same training on two sheets. */
function surelySame(a: Dated, b: Dated) {
  if (a.start !== b.start || batchNumber(a) !== batchNumber(b)) return false;
  if (a.sheet === b.sheet)
    return (
      a.end === b.end &&
      flat(a.title) === flat(b.title) &&
      flat(a.account ?? a.location) === flat(b.account ?? b.location) &&
      flat(a.trainer) === flat(b.trainer)
    );
  const [x, y] = [keywords(a.title), keywords(b.title)];
  const [small, large] = [Math.min(x.size, y.size), Math.max(x.size, y.size)];
  // "AI in SDLC" is not the same as every longer title with those words, nor by another trainer.
  return (
    small > 0 && small * 2 >= large && common(x, y) === small && common(people(a), people(b)) > 0
  );
}

/** Nothing rules out that these are one training, but the rows alone do not settle it. */
function maybeSame(a: Dated, b: Dated) {
  if (a.start > b.end || b.start > a.end) return false;
  const [batchA, batchB] = [batchNumber(a), batchNumber(b)];
  if (batchA && batchB && batchA !== batchB) return false;
  if (a.sheet === b.sheet && flat(a.account ?? a.location) !== flat(b.account ?? b.location))
    return false;
  const [who, whom] = [people(a), people(b)];
  if (who.size && whom.size && !common(who, whom)) return false;
  const [x, y] = [topic(a), topic(b)];
  const least = Math.min(x.size, y.size);
  return least > 0 && common(x, y) * 2 >= least;
}

const countable = (rows: ReportRow[]) =>
  rows.filter((r): r is Dated => r.column !== null && r.dateQuality === "exact");

function* pairs(rows: Dated[]): Generator<[Dated, Dated]> {
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) yield [rows[i], rows[j]];
}

/** Marks the second row of every training entered twice. A cancelled row gives way to a live one. */
export function markRepeats(
  rows: ReportRow[],
  judgedSame: (a: ReportRow, b: ReportRow) => boolean = () => false,
): ReportRow[] {
  const repeats = new Map<string, string>();
  for (const [a, b] of pairs(countable(rows))) {
    if (repeats.has(a.id) || repeats.has(b.id)) continue;
    if (!surelySame(a, b) && !(maybeSame(a, b) && judgedSame(a, b))) continue;
    const [keep, drop] =
      a.column === "cancelled" && b.column !== "cancelled" ? [b, a] : ([a, b] as const);
    repeats.set(drop.id, place(keep));
  }
  return rows.map((r) => (repeats.has(r.id) ? { ...r, repeats: repeats.get(r.id) } : r));
}

/** What two rows say, as a short key. It changes when either row does. */
export function pairKey(a: ReportRow, b: ReportRow) {
  const text = (r: ReportRow) =>
    JSON.stringify([r.sheet, r.title, r.account, r.location, r.trainer, r.vendor, r.start, r.end]);
  return createHash("sha256")
    .update([text(a), text(b)].sort().join("\n"))
    .digest("hex");
}

/** The pairs worth asking about. `rows` must already be marked. */
export const unclearPairs = (rows: ReportRow[]) =>
  [...pairs(countable(rows.filter((r) => !r.repeats)))].filter(([a, b]) => maybeSame(a, b));
