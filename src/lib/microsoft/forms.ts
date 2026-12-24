import "server-only";
import { z } from "zod";
import { withSystem } from "../db";
import type { FeedbackFields } from "../feedback";
import { listItems } from "./graph";

/** Which list column answers which part of the feedback form. */
export const formMapping = z.object({
  siteId: z.string(),
  listId: z.string(),
  url: z.string(),
  columns: z.object({
    training: z.string(),
    admin: z.string(),
    material: z.string(),
    trainer: z.string(),
    overall: z.string().nullable(),
    submitted: z.string().nullable(),
    comments: z.array(z.string()),
  }),
});
export type FormMapping = z.infer<typeof formMapping>;

const SCORES = {
  admin: "Administration",
  material: "Material",
  trainer: "Trainer",
  overall: "Overall",
};
export type Answers = {
  admin: number | null;
  material: number | null;
  trainer: number | null;
  overall: number | null;
  comments: string[];
  /** Answers given where a score from 0 to 5 was expected. Shown, never guessed at. */
  unreadable: string[];
};

const text = (value: unknown) => {
  const s = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  // A multi-line SharePoint column can wrap plain text in a <div>.
  return (
    /^\s*<(div|p)\b/i.test(s)
      ? s.replace(/<br\s*\/?>|<\/(p|div)>/gi, "\n").replace(/<[^>]+>/g, "")
      : s
  )
    .replace(/[\u200b\u0000]/g, "")
    .trim();
};
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** One list row as a feedback response. Wording is kept as written. */
export function readResponse(fields: Record<string, unknown>, columns: FormMapping["columns"]) {
  const answers: Answers = {
    admin: null,
    material: null,
    trainer: null,
    overall: null,
    comments: columns.comments.map((c) => text(fields[c])).filter(Boolean),
    unreadable: [],
  };
  for (const [part, label] of Object.entries(SCORES) as [keyof typeof SCORES, string][]) {
    const column = columns[part];
    const raw = column ? text(fields[column]) : "";
    if (!raw) continue;
    const value = /^\d+([.,]\d+)?$/.test(raw) ? Number(raw.replace(",", ".")) : NaN;
    if (value >= 0 && value <= 5) answers[part] = value;
    else answers.unreadable.push(`${label}: ${clip(raw, 60)}`);
  }
  const submitted = columns.submitted ? new Date(text(fields[columns.submitted])) : null;
  return {
    training: clip(text(fields[columns.training]).replace(/\s+/g, " "), 300) || null,
    submitted: submitted && !Number.isNaN(submitted.getTime()) ? submitted : null,
    answers,
  };
}

/** Averages to two decimals. Someone who skipped a question does not count for it. */
export function averages(responses: Answers[]) {
  const mean = (part: keyof typeof SCORES) => {
    const values = responses.map((r) => r[part]).filter((v) => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const round = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  const [admin, material, trainer, asked] = [
    mean("admin"),
    mean("material"),
    mean("trainer"),
    mean("overall"),
  ];
  const parts = [admin, material, trainer];
  const overall =
    asked ?? (parts.every((p) => p !== null) ? parts.reduce((a, b) => a + b, 0) / 3 : null);
  return {
    score_admin: round(admin),
    score_material: round(material),
    score_trainer: round(trainer),
    score_overall: round(overall),
  } satisfies Partial<FeedbackFields>;
}

/** Reads every connected list. A response that is already in a report is not changed any more. */
export async function pullResponses() {
  const connections = await withSystem(
    (tx) => tx`select id, name, mapping from forms_connections where active order by created_at`,
  );
  let added = 0;
  let changed = 0;
  const cut: string[] = [];
  for (const connection of connections) {
    const mapping = formMapping.parse(connection.mapping);
    const { columns } = mapping;
    const names = [
      columns.training,
      columns.admin,
      columns.material,
      columns.trainer,
      columns.overall,
      columns.submitted,
      ...columns.comments,
    ].filter((c) => c !== null);
    const { items, more } = await listItems(mapping.siteId, mapping.listId, [...new Set(names)]);
    if (more) cut.push(connection.name);
    const rows = items.map((item) => {
      const r = readResponse(item.fields, columns);
      return {
        external_id: `${mapping.listId}:${item.id}`,
        training_name: r.training,
        answers: r.answers,
        submitted_at: r.submitted?.toISOString() ?? item.createdDateTime ?? null,
      };
    });
    if (!rows.length) continue;
    const saved = await withSystem(
      (tx) => tx`
        insert into feedback_responses as f (external_id, connection_id, training_name, answers, submitted_at)
        select r.external_id, ${connection.id}, r.training_name, r.answers, r.submitted_at
        from jsonb_to_recordset(${tx.json(rows)})
          as r(external_id text, training_name text, answers jsonb, submitted_at timestamptz)
        on conflict (external_id) do update
          set training_name = excluded.training_name, answers = excluded.answers,
              submitted_at = excluded.submitted_at
          where f.feedback_id is null and (f.training_name, f.answers, f.submitted_at)
            is distinct from (excluded.training_name, excluded.answers, excluded.submitted_at)
        returning xmax = 0 as added`,
    );
    added += saved.filter((s) => s.added).length;
    changed += saved.filter((s) => !s.added).length;
  }
  return { connections: connections.length, added, changed, cut };
}
