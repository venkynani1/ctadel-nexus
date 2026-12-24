import type { NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { download } from "@/lib/documents/store";
import { isDriveKey } from "@/lib/microsoft/app";
import { downloadItem, getItem } from "@/lib/microsoft/graph";
import { MicrosoftError } from "@/lib/microsoft/oauth";

export const maxDuration = 60;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ drive: string }> },
) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  if (!can(user, "integrations", "manage"))
    return new Response("You do not have permission to download these files.", { status: 403 });
  const { drive: key } = await params;
  const query = request.nextUrl.searchParams;
  const [driveId, fileId, version] = [query.get("in"), query.get("file"), query.get("version")];
  if (!isDriveKey(key) || !driveId || !fileId) return new Response("Not found.", { status: 404 });
  try {
    const item = await getItem(key, driveId, fileId);
    const data = await downloadItem(key, driveId, fileId, version ?? undefined);
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('microsoft_download', 'integrations', ${key}, ${tx.json({ file: item.name })})`,
    );
    // Always a plain download, so a file from outside can never run as a page of this app.
    return download(item.name, "application/octet-stream", data);
  } catch (cause) {
    if (cause instanceof MicrosoftError) return new Response(cause.message, { status: 502 });
    throw cause;
  }
}
