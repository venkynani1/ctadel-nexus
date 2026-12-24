import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withSystem } from "../db";
import {
  appRegistration,
  callbackUrl,
  LOGIN_URL,
  saveCredential,
  scopesFor,
  tokenBundle,
  type AppRegistration,
  type DriveKey,
  type TokenBundle,
} from "./app";
import { decrypt } from "../crypto";

/** A problem with Microsoft, worded for the person who has to solve it. */
export class MicrosoftError extends Error {
  constructor(
    message: string,
    /** The saved sign-in no longer works, so only a person can repair it. */
    readonly signInAgain = false,
    readonly status = 0,
  ) {
    super(message);
  }
}

const random = () => randomBytes(32).toString("base64url");

/** What must survive the trip to Microsoft and back. Kept in an encrypted cookie. */
export const signInState = z.object({
  key: z.enum(["sharepoint", "onedrive"]),
  userId: z.uuid(),
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  startedAt: z.number(),
});
export type SignInState = z.infer<typeof signInState>;

export function startSignIn(app: AppRegistration, key: DriveKey, userId: string) {
  const saved: SignInState = {
    key,
    userId,
    state: random(),
    nonce: random(),
    verifier: random(),
    startedAt: Date.now(),
  };
  const url = new URL(`${LOGIN_URL}/${app.tenantId}/oauth2/v2.0/authorize`);
  url.search = new URLSearchParams({
    client_id: app.clientId,
    response_type: "code",
    redirect_uri: callbackUrl(),
    response_mode: "query",
    scope: scopesFor(key, app.siteAccess),
    state: saved.state,
    nonce: saved.nonce,
    code_challenge: createHash("sha256").update(saved.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), saved };
}

const tokenAnswer = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number(),
  scope: z.string().default(""),
  id_token: z.string().optional(),
});

/** Microsoft's error codes in plain words. Its own description can hold internal IDs, so it is not shown. */
export function signInProblem(code: string): MicrosoftError {
  switch (code) {
    case "access_denied":
      return new MicrosoftError("The sign-in was cancelled or the permission was not accepted.");
    case "consent_required":
    case "interaction_required":
    case "login_required":
      return new MicrosoftError(
        "Microsoft needs you to sign in again. If it asks for approval, a Microsoft administrator must give it first.",
        true,
      );
    case "invalid_grant":
      return new MicrosoftError("The Microsoft sign-in has expired. Connect again.", true);
    case "invalid_client":
      return new MicrosoftError(
        "Microsoft did not accept the client secret. It is wrong or has expired. Save a new one in the app registration.",
      );
    case "unauthorized_client":
    case "invalid_request":
    case "invalid_scope":
      return new MicrosoftError(
        "Microsoft refused this app registration. Check the client ID, the redirect address and the permissions.",
      );
    default:
      return new MicrosoftError(`Microsoft could not complete the sign-in (${code}).`);
  }
}

async function askForToken(app: AppRegistration, values: Record<string, string>) {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${LOGIN_URL}/${app.tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: app.clientId,
        client_secret: app.clientSecret,
        ...values,
      }),
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
      cache: "no-store",
    });
    body = await response.json();
  } catch {
    throw new MicrosoftError("Microsoft's sign-in service could not be reached. Try again later.");
  }
  if (!response.ok) {
    const code = z.object({ error: z.string().regex(/^\w{1,60}$/) }).safeParse(body);
    throw signInProblem(code.success ? code.data.error : `status ${response.status}`);
  }
  const parsed = tokenAnswer.safeParse(body);
  if (!parsed.success) throw new MicrosoftError("Microsoft sent an answer this app cannot read.");
  return parsed.data;
}

const expiry = (seconds: number) => Date.now() + seconds * 1000;

const idClaims = z.object({
  aud: z.string(),
  tid: z.string(),
  oid: z.string(),
  nonce: z.string(),
  exp: z.number(),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
});

/** The ID token comes straight from Microsoft over TLS, so its claims are checked, not its signature. */
export function readIdToken(token: string, app: AppRegistration, nonce: string) {
  let claims;
  try {
    claims = idClaims.parse(
      JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")),
    );
  } catch {
    throw new MicrosoftError("Microsoft sent an answer this app cannot read.");
  }
  if (
    claims.aud !== app.clientId ||
    claims.nonce !== nonce ||
    claims.tid.toLowerCase() !== app.tenantId ||
    claims.exp * 1000 < Date.now()
  )
    throw new MicrosoftError(
      "The Microsoft account does not belong to the registered organization.",
    );
  return {
    account: `${claims.tid}/${claims.oid}`,
    label: claims.preferred_username ?? claims.name ?? "Microsoft account",
  };
}

export async function finishSignIn(app: AppRegistration, saved: SignInState, code: string) {
  const answer = await askForToken(app, {
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(),
    code_verifier: saved.verifier,
    scope: scopesFor(saved.key, app.siteAccess),
  });
  if (!answer.refresh_token || !answer.id_token)
    throw new MicrosoftError(
      "Microsoft did not allow this app to stay connected. The offline_access permission is missing.",
    );
  const bundle: TokenBundle = {
    accessToken: answer.access_token,
    refreshToken: answer.refresh_token,
    expiresAt: expiry(answer.expires_in),
  };
  return { ...readIdToken(answer.id_token, app, saved.nonce), bundle, scopes: answer.scope };
}

/**
 * A working access token. The row lock makes parallel requests wait for one renewal, because
 * Microsoft replaces the refresh token each time.
 */
export async function accessToken(key: DriveKey, renew = false): Promise<string> {
  const result = await withSystem(async (tx) => {
    const [row] = await tx`
      select ciphertext, updated_at > now() - interval '10 seconds' as just_renewed
      from integration_credentials where integration_key = ${key} for update`;
    const app = await appRegistration(tx);
    if (!row || !app) return new MicrosoftError("This service is not connected.");
    const bundle = tokenBundle.parse(JSON.parse(decrypt(row.ciphertext, key)));
    if (bundle.expiresAt > Date.now() + 120_000 && (!renew || row.just_renewed))
      return bundle.accessToken;
    try {
      const answer = await askForToken(app, {
        grant_type: "refresh_token",
        refresh_token: bundle.refreshToken,
        scope: scopesFor(key, app.siteAccess),
      });
      const next: TokenBundle = {
        accessToken: answer.access_token,
        refreshToken: answer.refresh_token ?? bundle.refreshToken,
        expiresAt: expiry(answer.expires_in),
      };
      await saveCredential(tx, key, JSON.stringify(next), null);
      await tx`update integrations set status = 'connected' where key = ${key} and status = 'error'`;
      return next.accessToken;
    } catch (cause) {
      if (!(cause instanceof MicrosoftError)) throw cause;
      await tx`update integrations set last_error = ${cause.message},
                 status = case when ${cause.signInAgain} then 'error' else status end
               where key = ${key}`;
      return cause;
    }
  });
  if (result instanceof MicrosoftError) throw result;
  return result;
}
