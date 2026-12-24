"use server";

import { z } from "zod";
import { askAssistant, type AssistantAnswer } from "@/lib/ai/assistant";
import { AiError } from "@/lib/ai/client";
import { aiConnection } from "@/lib/ai/config";
import { requirePermission } from "@/lib/auth";
import { withSystem, withUser } from "@/lib/db";

const input = z.object({
  question: z.string().trim().min(3, "Type a question first.").max(1000, "Keep it shorter."),
  history: z
    .array(z.object({ question: z.string().max(1000), answer: z.string().max(4000) }))
    .max(6),
});

export async function ask(
  value: z.input<typeof input>,
): Promise<{ error: string } | Omit<AssistantAnswer, "lookups">> {
  const user = await requirePermission("assistant", "view");
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const connection = await aiConnection();
  if (!connection) return { error: "The AI provider is not set up yet." };
  const [limit] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`assistant:${user.id}`}, 40, '1 hour') as ok`,
  );
  if (!limit.ok) return { error: "You have reached the hourly limit for AI. Try again later." };
  try {
    const { question, history } = parsed.data;
    const { answer, results, lookups } = await askAssistant(connection, user, question, history);
    // The log says which records were looked up, not what was asked.
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('assistant_question', 'assistant', null,
             ${tx.json({ lookups: [...new Set(lookups)], model: connection.model })})`,
    );
    return { answer, results };
  } catch (cause) {
    if (cause instanceof AiError) return { error: cause.message };
    console.error("assistant failed", cause);
    return { error: "Something went wrong. Try again." };
  }
}
