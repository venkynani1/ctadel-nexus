import { can, getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { canPreview, download } from "@/lib/documents/store";
import type { Area } from "@/lib/modules";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  const file = await withUser(user.id, async (tx) => {
    // Row-level security hides documents of modules this person cannot view.
    const [found] = await tx`
      select d.file_name, d.content_type, document_module(d.kind) as module, f.data
      from documents d join stored_files f on f.path = d.storage_path
      where d.id = ${id} and (d.archived_at is null or ${can(user, "documents", "edit")})`;
    if (!found) return null;
    if (!can(user, found.module as Area, "export") && !can(user, "documents", "export"))
      return "refused";
    await tx`select write_audit('file_downloaded', 'documents', ${id}, '{}')`;
    return found;
  });
  if (!file) return new Response("Not found.", { status: 404 });
  if (file === "refused")
    return new Response("You do not have permission to download documents.", { status: 403 });
  const inline = new URL(request.url).searchParams.has("view") && canPreview(file.content_type);
  return download(file.file_name, file.content_type, file.data, inline);
}
