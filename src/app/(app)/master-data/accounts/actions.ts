"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser, type Tx } from "@/lib/db";
import { storeFile } from "@/lib/documents/store";
import { databaseMessage } from "@/lib/form-error";
import { readLogo } from "@/lib/reports/deck";
import type { FormState } from "@/lib/utils";

const lock = (tx: Tx) => tx`select pg_advisory_xact_lock(hashtext('nexus.workbook_import'))`;

/** Shows an account, with every spelling joined to it, under another name. */
export async function showAs(id: string, _: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const name = z.string().trim().min(1).max(200).safeParse(data.get("name"));
  if (!name.success) return { error: "Enter the account name to show." };
  let target: string;
  try {
    target = await withUser(user.id, async (tx) => {
      await lock(tx);
      const [account] = await tx`select id from accounts where id = ${z.uuid().parse(id)}`;
      if (!account) throw Object.assign(new Error("This account is gone"), { code: "P0001" });
      await tx`insert into accounts (name) values (${name.data}) on conflict do nothing`;
      const [typed] = await tx`
        select id, merged_into from accounts where lower(name) = lower(${name.data})`;
      if (typed.id === id) {
        await tx`update accounts set name = ${name.data} where id = ${id} and name <> ${name.data}`;
        return id;
      }
      // One of this account's own spellings takes over; a spelling of another account leads there.
      const other = typed.merged_into && typed.merged_into !== id ? typed.merged_into : typed.id;
      const spellings = await tx`
        update accounts set merged_into = null where merged_into = ${id} returning id`;
      await tx`update accounts set merged_into = ${other}
               where id = any(${[id, ...spellings.map((s) => s.id)]}) and id <> ${other}`;
      return other as string;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  revalidatePath("/", "layout");
  redirect(`/master-data/accounts/${target}`);
}

export async function separate(id: string): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  await withUser(
    user.id,
    (tx) => tx`update accounts set merged_into = null where id = ${z.uuid().parse(id)}`,
  );
  revalidatePath("/", "layout");
  return { success: "Separated." };
}

const MAX_LOGO = 1024 * 1024;

export async function saveLogo(id: string, _: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const account = z.uuid().parse(id);
  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a picture first." };
  if (file.size > MAX_LOGO) return { error: "Use a picture under 1 MB." };
  const bytes = Buffer.from(await file.arrayBuffer());
  // The type comes from the picture itself, not from its name.
  const logo = readLogo(bytes);
  if (!logo || logo.width < 20 || logo.height < 20 || Math.max(logo.width, logo.height) > 6000)
    return { error: "Use a PNG or JPEG picture between 20 and 6,000 pixels on each side." };
  try {
    await withUser(user.id, async (tx) => {
      const path = await storeFile(tx, "account_logo", `logo.${logo.extension}`, bytes);
      await tx`update accounts set logo_path = ${path} where id = ${account}`;
    });
  } catch (cause) {
    return { error: databaseMessage(cause) };
  }
  revalidatePath("/master-data/accounts", "layout");
  return { success: "Logo saved. New presentations use it." };
}

export async function removeLogo(id: string): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  await withUser(
    user.id,
    (tx) => tx`update accounts set logo_path = null where id = ${z.uuid().parse(id)}`,
  );
  revalidatePath("/master-data/accounts", "layout");
  return { success: "The uploaded logo is no longer used." };
}
