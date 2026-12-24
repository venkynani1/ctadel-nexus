import "server-only";
import { decrypt } from "../crypto";
import { withSystem } from "../db";

export type AiConfig = {
  provider: "anthropic" | "compatible";
  model: string;
  baseUrl: string | null;
};
export type AiConnection = AiConfig & { apiKey: string };

/** Whether AI can be used, without touching the key. */
export async function aiStatus() {
  return withSystem(async (tx) => {
    const [row] = await tx`
      select i.status, i.config, i.last_success_at, i.last_error, c.hint
      from integrations i left join integration_credentials c on c.integration_key = i.key
      where i.key = 'ai'`;
    return {
      connected: row.status === "connected" && Boolean(row.hint),
      status: row.status as "not_connected" | "connected" | "error",
      config: (row.config.provider ? row.config : null) as AiConfig | null,
      hint: row.hint as string | null,
      lastSuccessAt: row.last_success_at as Date | null,
      lastError: row.last_error as string | null,
    };
  });
}

/** Server only, and only after a permission check. */
export async function aiConnection(): Promise<AiConnection | null> {
  return withSystem(async (tx) => {
    const [row] = await tx`
      select i.config, c.ciphertext from integrations i
      join integration_credentials c on c.integration_key = i.key
      where i.key = 'ai' and i.status = 'connected'`;
    return row ? { ...(row.config as AiConfig), apiKey: decrypt(row.ciphertext, "ai") } : null;
  });
}
