"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AiError } from "@/lib/ai/client";
import { aiConnection } from "@/lib/ai/config";
import { extractRequirement } from "@/lib/ai/extract-requirement";
import { requirePermission } from "@/lib/auth";
import { withSystem, withUser, type Tx } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import {
  requirementForm,
  toValues,
  type Requirement,
  type RequirementValues,
} from "@/lib/requirement";
import { FileError, MAX_TEXT, readSource, type SourceFile } from "@/lib/source-file";
import type { FormState } from "@/lib/utils";

const uuid = z.uuid();

export type IntakeState =
  | { error: string; sourceText?: string }
  | { values: RequirementValues; sourceText: string; notes: string[] }
  | undefined;

/** Reads pasted text or a file and suggests field values. Nothing is saved until the person confirms. */
export async function readRequirement(_: IntakeState, data: FormData): Promise<IntakeState> {
  const user = await requirePermission("vendor_enquiry", "create");
  let source: SourceFile;
  const file = data.get("file");
  try {
    if (file instanceof File && file.size > 0) {
      source = await readSource(Buffer.from(await file.arrayBuffer()), file.name);
    } else {
      const text = String(data.get("text") ?? "").trim();
      if (!text) return { error: "Paste the requirement or choose a file first." };
      if (text.length > MAX_TEXT)
        return { error: "This text is too long. Paste only the part with the requirement." };
      source = { input: { text }, text, notes: [] };
    }
  } catch (cause) {
    if (cause instanceof FileError) return { error: cause.message };
    throw cause;
  }

  const connection = await aiConnection();
  if (!connection)
    return {
      error: "AI reading is not set up yet. Type the details in instead.",
      sourceText: source.text,
    };
  const [limit] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`ai:${user.id}`}, 40, '1 hour') as ok`,
  );
  if (!limit.ok)
    return {
      error: "You have reached the hourly limit for AI reading. Try again later.",
      sourceText: source.text,
    };

  try {
    const extracted = await extractRequirement(connection, source.input);
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('ai_extraction', 'training_requirements', null, ${tx.json({ model: connection.model })})`,
    );
    return { values: toValues(extracted), sourceText: source.text, notes: source.notes };
  } catch (cause) {
    if (cause instanceof AiError) return { error: cause.message, sourceText: source.text };
    throw cause;
  }
}

async function accountId(tx: Tx, name: string | null): Promise<string | null> {
  if (!name) return null;
  const find = async () =>
    (
      await tx`select id from accounts where lower(name) = lower(${name})
               union all select account_id from account_aliases where lower(alias) = lower(${name}) limit 1`
    )[0]?.id as string | undefined;
  const known = await find();
  if (known) return known;
  const [created] =
    await tx`insert into accounts (name) values (${name}) on conflict do nothing returning id`;
  return created?.id ?? (await find()) ?? null;
}

const columns = (r: Requirement, account: string | null) => ({
  account_id: account,
  course_title: r.course,
  topics: r.topics,
  trainer_profile: r.trainer_profile,
  tentative_start: r.start_date,
  tentative_end: r.end_date,
  dates_text: r.dates_text,
  duration_text: r.duration,
  mode: r.mode,
  location: r.location,
  participants: r.participants,
  lab_requirements: r.lab_requirements,
  additional_instructions: r.additional_instructions,
});

export async function createRequirement(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "create");
  const parsed = requirementForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let id: string;
  try {
    id = await withUser(user.id, async (tx) => {
      const [row] = await tx`
        insert into training_requirements ${tx({
          ...columns(parsed.data, await accountId(tx, parsed.data.account)),
          intake_source: parsed.data.intake_source,
          source_status: "WIP",
          status_key: "wip",
          created_by: user.id,
        })} returning id`;
      await tx`update training_requirements
               set received_month = date_trunc('month', now() at time zone 'Asia/Kolkata')::date where id = ${row.id}`;
      return row.id;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  redirect(`/vendor-enquiry/${id}`);
}

export async function updateRequirement(
  requirementId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "edit");
  const id = uuid.parse(requirementId);
  const parsed = requirementForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const status = z.string().max(30).parse(data.get("status_key"));
  try {
    await withUser(user.id, async (tx) => {
      const values = columns(parsed.data, await accountId(tx, parsed.data.account));
      await tx`update training_requirements r set ${tx(values)}, status_key = s.key,
                 source_status = case when r.status_key is distinct from s.key then s.label else r.source_status end
               from training_statuses s where r.id = ${id} and s.key = ${status}`;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  revalidatePath(`/vendor-enquiry/${id}`);
  return { success: "Requirement saved. The email below is written again." };
}
