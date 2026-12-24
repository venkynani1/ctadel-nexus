import { withSystem } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await withSystem((tx) => tx`select 1`);
    return Response.json({ status: "ok" });
  } catch (error) {
    console.error("health check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
