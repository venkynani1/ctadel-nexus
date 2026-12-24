"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import { DeckError } from "@/lib/reports/deck";
import { COLUMN_KEYS, monthPeriod, yearPeriod } from "@/lib/reports/figures";
import { FORMATS, makeReport, type Format } from "@/lib/reports/make";
import type { FormState } from "@/lib/utils";

const request = z.object({
  format: z.enum(Object.keys(FORMATS) as [Format, ...Format[]]),
  year: z.int().min(2000).max(2100),
  month: z.int().min(1).max(12).nullable(),
  choices: z.object({
    add: z.array(z.uuid()).max(5000),
    leaveOut: z.array(z.uuid()).max(5000),
    note: z.string().trim().max(200, "Keep the note under 200 characters."),
  }),
});
export type Made = { error: string } | { id: string; name: string };

export async function generateReport(input: z.input<typeof request>): Promise<Made> {
  const user = await requirePermission("training_reports", "create");
  const parsed = request.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { format, year, month, choices } = parsed.data;
  try {
    const period = month ? monthPeriod(year, month) : yearPeriod(year);
    const file = await withUser(user.id, (tx) =>
      makeReport(tx, user.id, period, format, choices, today()),
    );
    revalidatePath("/training-reports");
    return file;
  } catch (cause) {
    if (cause instanceof DeckError) return { error: cause.message };
    try {
      return { error: databaseMessage(cause) };
    } catch {
      console.error("report failed", cause);
      return { error: "The report failed its own checks, so no file was saved. Try again." };
    }
  }
}

export async function saveSource(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const kind = z.enum(["requirement_status", "ctadel_metrics"]).safeParse(data.get("workbook"));
  if (!kind.success) return { error: "Choose a workbook." };
  const all = z.array(z.string().max(100)).max(50).parse(data.getAll("sheet"));
  const counted = new Set(z.array(z.string().max(100)).max(50).parse(data.getAll("counted")));
  if (all.length && !all.some((s) => counted.has(s)))
    return { error: "Keep at least one sheet in the reports." };
  await withUser(user.id, async (tx) => {
    const [now] = await tx`
      select w.kind from reporting_sources r join master_workbooks w on w.id = r.workbook_id
      where r.report_type = 'monthly'`;
    // The other workbook has other sheets, so it starts with all of them.
    const leftOut = now.kind === kind.data ? all.filter((s) => !counted.has(s)) : [];
    await tx`update reporting_sources set left_out_sheets = ${leftOut},
             workbook_id = (select id from master_workbooks where kind = ${kind.data})`;
    await tx`select write_audit('report_source_changed', 'reporting_sources', null,
             ${tx.json({ workbook: kind.data, left_out: leftOut })})`;
  });
  revalidatePath("/", "layout");
  return { success: "Saved. New reports and the dashboard use this source." };
}

export async function saveStatuses(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const column = z.enum(["", ...COLUMN_KEYS]).transform((v) => v || null);
  const saved = await withUser(user.id, async (tx) => {
    const statuses = await tx`select key from training_statuses`;
    for (const { key } of statuses) {
      const value = column.safeParse(data.get(`column_${key}`));
      if (value.success)
        await tx`update training_statuses set report_column = ${value.data} where key = ${key}`;
    }
    const words = z.array(z.string().min(1).max(100)).max(100).parse(data.getAll("word"));
    const keys = data.getAll("meaning").map(String);
    for (const [i, word] of words.entries()) {
      if (!keys[i]) continue;
      if (!statuses.some((s) => s.key === keys[i])) return false;
      await tx`insert into status_mappings (source_status, status_key)
               values (${word.toLowerCase()}, ${keys[i]})
               on conflict (source_status) do update set status_key = excluded.status_key`;
    }
    await tx`select write_audit('report_statuses_changed', 'training_statuses', null, '{}')`;
    return true;
  });
  if (!saved) return { error: "Choose a status from the list." };
  revalidatePath("/", "layout");
  return { success: "Saved. New reports count statuses this way." };
}
