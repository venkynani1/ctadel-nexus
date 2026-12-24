"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AiError, askForObject } from "@/lib/ai/client";
import { aiConnection, aiStatus, type AiConfig, type AiConnection } from "@/lib/ai/config";
import { providerAddress } from "@/lib/ai/address";
import { requirePermission } from "@/lib/auth";
import { canEncrypt, encrypt } from "@/lib/crypto";
import { withSystem, withUser } from "@/lib/db";
import type { FormState } from "@/lib/utils";

const form = z.object({
  provider: z.enum(["anthropic", "compatible"]),
  model: z
    .string()
    .trim()
    .regex(/^[\w.:/@-]{2,120}$/, "Enter the model name exactly as the provider writes it."),
  baseUrl: z.string().trim().max(300),
  apiKey: z.string().trim().max(500),
});

/** A tiny request with no company data. Throws AiError when the connection does not work. */
async function test(connection: AiConnection) {
  await askForObject(connection, {
    system: "This is a connection test. Set ok to true.",
    input: { text: "Connection test." },
    schema: z.object({ ok: z.boolean() }),
    name: "connection_test",
  });
}

export async function saveAi(_: FormState, data: FormData): Promise<FormState> {
  const user = await requirePermission("integrations", "manage");
  if (!canEncrypt())
    return { error: "Set CREDENTIALS_KEY on the server first. The deployment guide explains how." };
  const parsed = form.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { provider, model } = parsed.data;
  const baseUrl = provider === "compatible" ? providerAddress(parsed.data.baseUrl) : null;
  if (provider === "compatible" && !baseUrl)
    return {
      error: "Enter the provider's public https address, such as https://api.example.com/v1.",
    };

  const before = await aiStatus();
  const sameTarget = before.config?.provider === provider && before.config.baseUrl === baseUrl;
  // A saved key is never sent to a different provider or address.
  if (!parsed.data.apiKey && !(sameTarget && before.connected))
    return { error: "Enter the API key for this provider." };
  const apiKey = parsed.data.apiKey || (await aiConnection())!.apiKey;
  const config: AiConfig = { provider, model, baseUrl };
  try {
    await test({ ...config, apiKey });
  } catch (cause) {
    if (cause instanceof AiError) return { error: `Not saved. ${cause.message}` };
    throw cause;
  }
  await withSystem(async (tx) => {
    await tx`insert into integration_credentials ${tx({
      integration_key: "ai",
      ciphertext: encrypt(apiKey, "ai"),
      hint: apiKey.slice(-4),
    })} on conflict (integration_key) do update
      set ciphertext = excluded.ciphertext, hint = excluded.hint, updated_at = now()`;
  });
  await withUser(user.id, async (tx) => {
    await tx`update integrations set status = 'connected', config = ${tx.json(config)}, last_success_at = now(),
             last_error = null where key = 'ai'`;
    await tx`select write_audit('ai_connected', 'integrations', 'ai', ${tx.json({ provider, model })})`;
  });
  revalidatePath("/", "layout");
  return { success: "Connected. The test request worked." };
}

export async function testAi(): Promise<FormState> {
  const user = await requirePermission("integrations", "manage");
  const connection = await aiConnection();
  if (!connection) return { error: "AI is not connected." };
  let problem: string | null = null;
  try {
    await test(connection);
  } catch (cause) {
    if (!(cause instanceof AiError)) throw cause;
    problem = cause.message;
  }
  await withUser(
    user.id,
    (tx) =>
      tx`update integrations set last_error = ${problem},
         last_success_at = case when ${problem === null} then now() else last_success_at end where key = 'ai'`,
  );
  revalidatePath("/administration/ai");
  return problem ? { error: problem } : { success: "The connection works." };
}

export async function disconnectAi(): Promise<FormState> {
  const user = await requirePermission("integrations", "manage");
  await withSystem((tx) => tx`delete from integration_credentials where integration_key = 'ai'`);
  await withUser(user.id, async (tx) => {
    await tx`update integrations set status = 'not_connected', config = '{}', last_error = null where key = 'ai'`;
    await tx`select write_audit('ai_disconnected', 'integrations', 'ai', '{}')`;
  });
  revalidatePath("/", "layout");
  return { success: "Disconnected. The saved key is deleted." };
}
