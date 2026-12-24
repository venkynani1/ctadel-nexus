"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { COLUMN_KEYS } from "@/lib/reports/figures";
import type { FormState } from "@/lib/utils";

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
