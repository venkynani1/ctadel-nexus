import { createHash, timingSafeEqual } from "node:crypto";
import { withSystem } from "@/lib/db";
import { synchronize } from "@/lib/microsoft/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Called once a day by Vercel, which sends CRON_SECRET. Answers with counts only. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const sent = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(sent), digest(`Bearer ${secret}`)))
    return Response.json({ error: "Not allowed." }, { status: 401 });
  const [setting] = await withSystem(
    (tx) => tx`select value from app_settings where key = 'daily_sync'`,
  );
  if (setting?.value !== true) return Response.json({ status: "off" });
  const results = await synchronize(true);
  return Response.json({
    status: results.every((r) => r.ok) ? "ok" : "problem",
    services: results.length,
  });
}
