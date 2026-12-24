import "server-only";
import { z } from "zod";
import { appUrl } from "./app-url";

const schema = z.object({
  DATABASE_URL: z.string().startsWith("postgres"),
  APP_URL: z.url(),
});

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, so a build does not need runtime secrets. */
export function env() {
  if (cached) return cached;
  const parsed = schema.safeParse({ ...process.env, APP_URL: appUrl() });
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
  }
  return (cached = parsed.data);
}
