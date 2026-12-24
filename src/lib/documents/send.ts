import "server-only";
import { can, getCurrentUser, type CurrentUser } from "../auth";
import { withUser, type Tx } from "../db";
import type { Action, Area } from "../modules";
import { DocumentError } from "./error";
import { download } from "./store";

const say = (message: string, status: number) => new Response(message, { status });

/** Makes a file for a signed-in person and hands it over. Nothing is kept but a line in the log. */
export async function sendFile(
  request: Request,
  [area, action]: [Area, Action],
  make: (
    tx: Tx,
    form: Record<string, unknown>,
    user: CurrentUser,
  ) => Promise<{ name: string; data: Buffer }>,
) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return say("Sign in again, then try once more.", 401);
  if (!can(user, area, action)) return say("You do not have permission to make this file.", 403);
  try {
    const form = Object.fromEntries(await request.formData());
    const file = await withUser(user.id, async (tx) => {
      const made = await make(tx, form, user);
      await tx`select write_audit('file_made', ${area}, null, ${tx.json({ name: made.name })})`;
      return made;
    });
    return download(file);
  } catch (cause) {
    if (cause instanceof DocumentError) return say(cause.message, 400);
    console.error("file failed", area, cause);
    return say("The file could not be made. Try again.", 500);
  }
}
