"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AiError } from "@/lib/ai/client";
import { aiConnection } from "@/lib/ai/config";
import { extractRequirement } from "@/lib/ai/extract-requirement";
import { requirePermission } from "@/lib/auth";
import { withSystem, withUser, type Tx } from "@/lib/db";
import { enquiryBody, enquirySubject, type EmailRequirement } from "@/lib/enquiry-email";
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
  return { success: "Requirement saved. Emails already drafted are not changed." };
}

export async function createEnquiry(
  requirementId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "create");
  const id = uuid.parse(requirementId);
  const mode = z.enum(["group", "individual"]).parse(data.get("mode"));
  const contacts = z.array(uuid).max(200).parse(data.getAll("contact"));
  if (!contacts.length) return { error: "Select at least one vendor contact." };

  let enquiry: string;
  try {
    enquiry = await withUser(user.id, async (tx) => {
      const [r] = await tx<(EmailRequirement & { id: string })[]>`
        select id, course_title as course, topics, trainer_profile, tentative_start::text as start_date,
               tentative_end::text as end_date, dates_text, duration_text as duration, mode, location,
               participants, lab_requirements, additional_instructions
        from training_requirements where id = ${id} and archived_at is null`;
      if (!r)
        throw Object.assign(new Error("This requirement no longer exists"), { code: "P0001" });
      const people = await tx`
        select c.id, c.name,
               (select b.course_title from training_batches b
                where b.vendor_id = v.id and b.status_key = 'completed' and b.archived_at is null
                order by b.end_date desc nulls last limit 1) as past
        from vendor_contacts c join vendors v on v.id = c.vendor_id
        where c.id = any(${contacts}) and c.archived_at is null and v.archived_at is null`;
      if (people.length !== new Set(contacts).size)
        throw Object.assign(
          new Error("A selected contact is no longer available. Reload the page"),
          { code: "P0001" },
        );

      const subject = enquirySubject(r);
      const [row] = await tx`insert into vendor_enquiries ${tx({
        requirement_id: id,
        mode,
        subject,
        body: enquiryBody(r, { greeting: "Hello,", sender: user.fullName }),
        created_by: user.id,
      })} returning id`;
      await tx`insert into enquiry_recipients ${tx(
        people.map((p) => ({
          enquiry_id: row.id,
          contact_id: p.id,
          subject: mode === "individual" ? subject : null,
          body:
            mode === "individual"
              ? enquiryBody(r, {
                  greeting: `Dear ${p.name},`,
                  sender: user.fullName,
                  pastCourse: p.past,
                })
              : null,
        })),
      )}`;
      return row.id as string;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  redirect(`/vendor-enquiry/emails/${enquiry}`);
}

const email = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "Enter a subject.")
    .max(500)
    .refine((v) => !/[\r\n]/.test(v), "Keep the subject on one line."),
  body: z.string().trim().min(1, "The email body is empty.").max(50_000),
});

/** Saves one email, and with step "send" also records that the person has sent it. */
export async function saveEmail(
  enquiryId: string,
  recipientId: string | null,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "edit");
  const id = uuid.parse(enquiryId);
  const recipient = recipientId && uuid.parse(recipientId);
  const parsed = email.safeParse({
    subject: data.get("subject"),
    body: String(data.get("body")).replace(/\r\n/g, "\n"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const send = data.get("step") === "send";
  const saved = await withUser(user.id, async (tx) => {
    // Lock the enquiry so that saving and marking as sent cannot cross each other.
    const [enquiry] = await tx`select mode from vendor_enquiries where id = ${id} for update`;
    if (!enquiry || (enquiry.mode === "individual") !== Boolean(recipient)) return false;
    const [sent] = await tx`
      select 1 from enquiry_recipients where enquiry_id = ${id} and marked_sent_at is not null
        and (${recipient}::uuid is null or id = ${recipient}::uuid) limit 1`;
    if (sent) return false;
    if (recipient)
      await tx`update enquiry_recipients set ${tx(parsed.data)} where id = ${recipient} and enquiry_id = ${id}`;
    else await tx`update vendor_enquiries set ${tx(parsed.data)} where id = ${id}`;
    if (send) {
      await tx`update enquiry_recipients set marked_sent_at = now()
               where enquiry_id = ${id} and (${recipient}::uuid is null or id = ${recipient}::uuid)`;
      await tx`select write_audit('enquiry_marked_sent', 'vendor_enquiries', ${id}, '{}')`;
    }
    return true;
  });
  revalidatePath(`/vendor-enquiry/emails/${id}`);
  if (!saved)
    return { error: "This email is already marked as sent, so it can no longer be changed." };
  return { success: send ? "Marked as sent." : "Changes saved." };
}

export async function undoSent(enquiryId: string, recipientId: string | null): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "edit");
  const id = uuid.parse(enquiryId);
  const recipient = recipientId && uuid.parse(recipientId);
  const error = await withUser(user.id, async (tx) => {
    const [replied] = await tx`
      select 1 from enquiry_recipients where enquiry_id = ${id} and replied_at is not null
        and (${recipient}::uuid is null or id = ${recipient}::uuid) limit 1`;
    if (replied) return "A vendor has already replied. Clear the reply first.";
    await tx`update enquiry_recipients set marked_sent_at = null
             where enquiry_id = ${id} and (${recipient}::uuid is null or id = ${recipient}::uuid)`;
    await tx`select write_audit('enquiry_sent_undone', 'vendor_enquiries', ${id}, '{}')`;
    return null;
  });
  revalidatePath(`/vendor-enquiry/emails/${id}`);
  return error ? { error } : { success: "This email is a draft again." };
}

export async function setReplied(
  enquiryId: string,
  recipientId: string,
  replied: boolean,
): Promise<FormState> {
  const user = await requirePermission("vendor_enquiry", "edit");
  const id = uuid.parse(enquiryId);
  await withUser(
    user.id,
    (
      tx,
    ) => tx`update enquiry_recipients set replied_at = ${z.boolean().parse(replied) ? new Date() : null}
               where id = ${uuid.parse(recipientId)} and enquiry_id = ${id} and marked_sent_at is not null`,
  );
  revalidatePath(`/vendor-enquiry/emails/${id}`);
  return undefined;
}
