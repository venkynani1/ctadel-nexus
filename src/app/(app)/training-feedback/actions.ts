"use server";

import { z } from "zod";
import { AiError } from "@/lib/ai/client";
import { aiConnection } from "@/lib/ai/config";
import { organizeComments } from "@/lib/ai/organize-comments";
import { requirePermission } from "@/lib/auth";
import { withSystem, withUser } from "@/lib/db";

export async function tidyComments(
  text: string,
): Promise<{ comments: string } | { error: string }> {
  const user = await requirePermission("training_feedback", "create");
  const source = z.string().max(60_000).safeParse(text);
  if (!source.success) return { error: "This text is too long. Paste it in parts." };
  if (!source.data.trim()) return { error: "Paste the comments first." };
  const connection = await aiConnection();
  if (!connection) return { error: "The AI provider is not set up yet. Edit the lines yourself." };
  const [limit] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`ai:${user.id}`}, 40, '1 hour') as ok`,
  );
  if (!limit.ok) return { error: "You have reached the hourly limit for AI. Try again later." };
  try {
    const comments = await organizeComments(connection, source.data);
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('ai_comments', 'training_feedback', null, ${tx.json({ model: connection.model })})`,
    );
    if (!comments.length)
      return {
        error: "This text has only empty answers, such as NA. Write or paste a comment first.",
      };
    return { comments: comments.map((c) => c.replace(/\s+/g, " ")).join("\n") };
  } catch (cause) {
    if (cause instanceof AiError) return { error: cause.message };
    throw cause;
  }
}
