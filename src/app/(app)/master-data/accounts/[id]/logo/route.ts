import { can, getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { accountLogos } from "@/lib/reports/logos";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  if (!can(user, "master_data", "view")) return new Response("Not allowed.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  const logo = await withUser(user.id, async (tx) => {
    const [account] = await tx`select name from accounts where id = ${id}`;
    return account && (await accountLogos(tx, [account.name])).get(account.name.toLowerCase());
  });
  if (!logo) return new Response("Not found.", { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.extension === "png" ? "image/png" : "image/jpeg",
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
