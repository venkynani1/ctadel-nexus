import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { can, getCurrentUser } from "@/lib/auth";
import { decrypt } from "@/lib/crypto";
import { withSystem, withUser } from "@/lib/db";
import { appRegistration, saveCredential, type DriveConfig } from "@/lib/microsoft/app";
import {
  finishSignIn,
  MicrosoftError,
  signInProblem,
  signInState,
  type SignInState,
} from "@/lib/microsoft/oauth";
import { appUrl } from "@/lib/app-url";
import { cookieOptions } from "@/lib/cookies";
import { SIGN_IN_COOKIE } from "../../sign-in-cookie";

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function readCookie(value: string | undefined): SignInState | null {
  try {
    const saved = signInState.parse(
      JSON.parse(decrypt(Buffer.from(value!, "base64url"), SIGN_IN_COOKIE)),
    );
    return Date.now() - saved.startedAt < 600_000 ? saved : null;
  } catch {
    return null;
  }
}

/** Microsoft sends people back here after they sign in. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  const answer = (path: string) => {
    const response = NextResponse.redirect(new URL(path, appUrl()));
    response.cookies.set(SIGN_IN_COOKIE, "", {
      ...cookieOptions(appUrl()),
      path: "/integrations/microsoft",
      maxAge: 0,
    });
    return response;
  };
  if (!user || user.mustChangePassword) return answer("/login");
  if (!can(user, "integrations", "manage")) return answer("/no-access");

  const query = request.nextUrl.searchParams;
  const saved = readCookie(request.cookies.get(SIGN_IN_COOKIE)?.value);
  // Without a matching state, this answer does not belong to a sign-in this person started here.
  if (!saved || saved.userId !== user.id || !same(saved.state, query.get("state") ?? ""))
    return answer("/integrations?problem=expired");
  const key = saved.key;
  const failed = async (message: string) => {
    await withSystem(
      (tx) => tx`update integrations set last_error = ${message} where key = ${key}`,
    );
    return answer(`/integrations/${key}`);
  };

  const error = query.get("error");
  if (error)
    return failed(signInProblem(/^\w{1,60}$/.test(error) ? error : "unknown error").message);
  const code = query.get("code");
  const app = await withSystem(appRegistration);
  if (!code || !app) return failed("The sign-in was not completed. Connect again.");
  try {
    const { account, label, bundle, scopes } = await finishSignIn(app, saved, code);
    await withSystem(async (tx) => {
      const [before] = await tx`select config from integrations where key = ${key} for update`;
      const config = before.config as DriveConfig;
      // OneDrive folders belong to one person, so another account starts without them.
      if (key === "onedrive" && config.account && config.account !== account) {
        await tx`delete from storage_locations where integration_key = 'onedrive'`;
        await tx`delete from workbook_sources where integration_key = 'onedrive'`;
      }
      await saveCredential(tx, key, JSON.stringify(bundle), null);
      await tx`update integrations set status = 'connected', account_label = ${label}, last_error = null,
                 last_success_at = now(), config = config || ${tx.json({ account, scopes })} where key = ${key}`;
    });
    await withUser(
      user.id,
      (tx) => tx`select write_audit('microsoft_connected', 'integrations', ${key}, '{}')`,
    );
  } catch (cause) {
    if (cause instanceof MicrosoftError) return failed(cause.message);
    throw cause;
  }
  return answer(`/integrations/${key}`);
}
