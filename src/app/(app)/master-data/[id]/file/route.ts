import { getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { CONTENT_TYPES, download } from "@/lib/documents/store";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  // The workbook holds employee details, so it needs more than read access.
  if (!user.permissions.has("master_data.export") && !user.permissions.has("master_data.manage"))
    return new Response("You do not have permission to download workbooks.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  const [file] = await withUser(
    user.id,
    (tx) => tx`select v.file_name, f.data,
                      write_audit('file_downloaded', 'workbook_versions', v.id::text, '{}')
               from workbook_versions v
               join stored_files f on f.path = v.storage_path where v.id = ${id}`,
  );
  if (!file) return new Response("Not found.", { status: 404 });
  return download(file.file_name, CONTENT_TYPES.xlsx, file.data);
}
