"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { UPLOAD_KINDS } from "@/lib/documents/repository";
import { storeDocument } from "@/lib/documents/store";
import { checkUpload } from "@/lib/documents/upload";
import { databaseMessage } from "@/lib/form-error";
import { FileError } from "@/lib/source-file";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";

const form = z.object({
  kind: z.enum(UPLOAD_KINDS, "Choose what the file is."),
  vendor: z.uuid("Choose the vendor."),
  trainer: z.union([z.literal("").transform(() => null), z.uuid()]).optional(),
  course: z
    .string()
    .trim()
    .max(300)
    .transform((v) => v || undefined),
});

export async function addDocument(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("documents", "view");
  const parsed = form.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the file first." };
  if (file.size > MAX_FILE_BYTES) return { error: FILE_TOO_LARGE };
  const { kind, vendor, course } = parsed.data;
  const trainer = kind === "trainer_profile" ? (parsed.data.trainer ?? null) : null;
  let name: string;
  try {
    const content = Buffer.from(await file.arrayBuffer());
    ({ name } = checkUpload(content, file.name));
    const problem = await withUser(user.id, async (tx) => {
      const [allowed] = await tx`select may_add_document(${kind}) as yes`;
      if (!allowed.yes) return "You do not have permission to add this kind of document.";
      const [found] = await tx`
        select 1 from vendors v where v.id = ${vendor} and (${trainer}::uuid is null
          or exists (select 1 from vendor_trainers where vendor_id = v.id and trainer_id = ${trainer}::uuid))`;
      if (!found) return "This trainer is not on file for this vendor.";
      await storeDocument(
        tx,
        { name, data: content },
        { kind, course_title: course, vendor_id: vendor, trainer_id: trainer, created_by: user.id },
      );
    });
    if (problem) return { error: problem };
  } catch (cause) {
    return { error: cause instanceof FileError ? cause.message : databaseMessage(cause) };
  }
  revalidatePath("/documents");
  revalidatePath(`/vendors/${vendor}`);
  return { success: `${name} is saved.` };
}

/** Only for files people added. Nothing is deleted, and an archived file can be brought back. */
export async function setArchived(id: string, archived: boolean): Promise<FormState> {
  const user = await requirePermission("documents", "view");
  if (!can(user, "documents", "edit")) return { error: "You do not have permission to do this." };
  const changed = await withUser(
    user.id,
    (tx) => tx`update documents set archived_at = case when ${archived} then now() end
               where id = ${z.uuid().parse(id)} and kind = any(${[...UPLOAD_KINDS]})
                 and (archived_at is null) = ${archived} returning id`,
  );
  revalidatePath("/documents");
  return changed.length
    ? { success: archived ? "Archived." : "Restored." }
    : { error: "This file has already changed. Reload the page." };
}
