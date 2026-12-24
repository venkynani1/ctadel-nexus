"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import type { FormState } from "@/lib/utils";

const name = z.string().trim().min(1).max(120);

export async function updateName(_: FormState, data: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = name.safeParse(data.get("fullName"));
  if (!parsed.success) return { error: "Enter a name of up to 120 characters." };
  await withUser(user.id, (tx) => tx`select update_own_name(${parsed.data})`);
  revalidatePath("/", "layout");
  return { success: "Name saved." };
}
