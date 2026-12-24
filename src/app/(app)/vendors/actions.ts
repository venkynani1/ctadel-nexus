"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import { FileError } from "@/lib/source-file";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import { cleanWebsite, parseVendorWorkbook, splitList } from "@/lib/vendor-workbook";
import { importVendors, type ImportSummary } from "@/lib/vendors";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const uuid = z.uuid();
const refresh = (vendorId: string) => revalidatePath(`/vendors/${vendorId}`);
const firstIssue = (error: z.ZodError) => error.issues[0].message;

const vendorForm = z.object({
  name: z.string().trim().min(1, "Enter the vendor name.").max(200),
  website: z
    .string()
    .max(500)
    .transform((v, ctx) => {
      const clean = cleanWebsite(v);
      if (clean === undefined) {
        ctx.addIssue({ code: "custom", message: "Enter a valid web address." });
        return z.NEVER;
      }
      return clean;
    }),
  specializations: z.string().max(4000).transform(splitList),
  notes: optional(5000),
});

export async function createVendor(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("vendors", "create");
  const parsed = vendorForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  let id: string;
  try {
    id = await withUser(user.id, async (tx) => {
      const [row] =
        await tx`insert into vendors ${tx({ ...parsed.data, created_by: user.id })} returning id`;
      return row.id;
    });
  } catch (cause) {
    return { error: databaseMessage(cause, "A vendor with this name already exists.") };
  }
  redirect(`/vendors/${id}`);
}

export async function updateVendor(
  vendorId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendors", "edit");
  const id = uuid.parse(vendorId);
  const parsed = vendorForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const archived = data.get("status") === "archived";
  try {
    await withUser(
      user.id,
      (tx) => tx`update vendors set ${tx(parsed.data)},
                   archived_at = case when ${archived} then coalesce(archived_at, now()) end
                 where id = ${id}`,
    );
  } catch (cause) {
    return { error: databaseMessage(cause, "A vendor with this name already exists.") };
  }
  refresh(id);
  return { success: "Vendor saved." };
}

const contactForm = z.object({
  name: z.string().trim().min(1, "Enter the contact's name.").max(200),
  email: z
    .email("Enter a valid email.")
    .max(254)
    .transform((v) => v.toLowerCase()),
  phone: optional(50),
  designation: optional(200),
});

export async function saveContact(
  vendorId: string,
  contactId: string | null,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendors", contactId ? "edit" : "create");
  const vendor = uuid.parse(vendorId);
  const id = contactId && uuid.parse(contactId);
  const parsed = contactForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const archived = data.get("status") === "archived";
  const wantsPrimary = data.get("primary") === "on" && !archived;
  try {
    await withUser(user.id, async (tx) => {
      const [other] = await tx`
        select id from vendor_contacts
        where vendor_id = ${vendor} and is_primary and archived_at is null and id is distinct from ${id}::uuid`;
      const primary = wantsPrimary || (!other && !archived);
      if (primary && other)
        await tx`update vendor_contacts set is_primary = false where id = ${other.id}`;
      const values = { ...parsed.data, is_primary: primary };
      if (id)
        await tx`update vendor_contacts set ${tx(values)},
                   archived_at = case when ${archived} then coalesce(archived_at, now()) end
                 where id = ${id} and vendor_id = ${vendor}`;
      else await tx`insert into vendor_contacts ${tx({ ...values, vendor_id: vendor })}`;
    });
  } catch (cause) {
    return { error: databaseMessage(cause, "This vendor already has a contact with this email.") };
  }
  refresh(vendor);
  return { success: "Contact saved." };
}

const trainerForm = z.object({
  full_name: z.string().trim().min(1, "Enter the trainer's name.").max(200),
  email: z.union([z.literal("").transform(() => null), z.email("Enter a valid email.").max(254)]),
  profile_summary: optional(8000),
});

export async function saveTrainer(
  vendorId: string,
  trainerId: string | null,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendors", trainerId ? "edit" : "create");
  const vendor = uuid.parse(vendorId);
  const id = trainerId && uuid.parse(trainerId);
  const parsed = trainerForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  try {
    await withUser(user.id, async (tx) => {
      if (id) {
        await tx`update trainers set ${tx(parsed.data)} where id = ${id}
                 and id in (select trainer_id from vendor_trainers where vendor_id = ${vendor})`;
        return;
      }
      const [trainer] = await tx`
        insert into trainers ${tx({ ...parsed.data, trainer_type: "external" })} returning id`;
      await tx`insert into vendor_trainers ${tx({ vendor_id: vendor, trainer_id: trainer.id })}`;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  refresh(vendor);
  return { success: "Trainer saved." };
}

const money = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || /^\d{1,11}(\.\d{1,2})?$/.test(v),
    "Enter amounts as plain numbers, such as 2500 or 2500.50.",
  )
  .transform((v) => v || null);
const quotationForm = z
  .object({
    course_title: z.string().trim().min(1, "Enter the course.").max(300),
    currency: z.enum(["INR", "USD"]),
    rate_per_hour: money,
    lab_cost: money,
    total_cost: money,
    quoted_on: z.union([z.literal("").transform(() => null), z.iso.date("Enter a valid date.")]),
    notes: optional(4000),
  })
  .refine((v) => v.rate_per_hour || v.lab_cost || v.total_cost, {
    message: "Enter at least one amount.",
  });

export async function addQuotation(
  vendorId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("vendor_commercials", "create");
  const vendor = uuid.parse(vendorId);
  const parsed = quotationForm.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  try {
    await withUser(
      user.id,
      (tx) => tx`insert into vendor_quotations ${tx({ ...parsed.data, vendor_id: vendor })}`,
    );
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  refresh(vendor);
  return { success: "Quotation saved." };
}

export type ImportState =
  | { error?: string; problems?: string[]; preview?: ImportSummary; done?: ImportSummary }
  | undefined;

/** Checking runs the whole import and rolls it back, so the preview is exactly what will happen. */
export async function importVendorFile(_: ImportState, data: FormData): Promise<ImportState> {
  const user = await requirePermission("vendors", "manage");
  const file = data.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an Excel file." };
  if (file.size > MAX_FILE_BYTES) return { error: FILE_TOO_LARGE };
  const apply = data.get("step") === "apply";
  let summary: ImportSummary | undefined;
  const preview = new Error("preview");
  try {
    const { rows, problems } = await parseVendorWorkbook(Buffer.from(await file.arrayBuffer()));
    if (problems.length) return { problems };
    await withUser(user.id, async (tx) => {
      summary = await importVendors(tx, rows, user.id);
      if (!apply) throw preview;
      await tx`select write_audit('vendor_import', 'vendors', null, ${tx.json({
        file: file.name.slice(0, 200),
        new_vendors: summary.newVendors.length,
        new_contacts: summary.newContacts,
      })})`;
    });
  } catch (cause) {
    if (cause === preview) return { preview: summary };
    if (cause instanceof FileError) return { error: cause.message };
    return { error: databaseMessage(cause) };
  }
  revalidatePath("/vendors");
  return { done: summary };
}
