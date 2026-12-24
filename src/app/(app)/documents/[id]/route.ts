import { can, getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { download } from "@/lib/documents/store";
import type { Area } from "@/lib/modules";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  // Row-level security hides documents of modules this person cannot view.
  const [file] = await withUser(
    user.id,
    (tx) => tx`
      select d.file_name, d.content_type, document_module(d.kind) as module, f.data
      from documents d join stored_files f on f.path = d.storage_path
      where d.id = ${id} and d.archived_at is null`,
  );
  if (!file) return new Response("Not found.", { status: 404 });
  if (!can(user, file.module as Area, "export") && !can(user, "documents", "export"))
    return new Response("You do not have permission to download documents.", { status: 403 });
  return download(file.file_name, file.content_type, file.data);
}
