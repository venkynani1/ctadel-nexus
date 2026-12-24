import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { cookieOptions, sessionCookie } from "./cookies";
import { withSystem, type Tx } from "./db";
import { env } from "./env";
import { passwordMatches } from "./password-hash";

const DAY = 24 * 60 * 60;
const MAX_AGE = 30 * DAY;

const hashToken = (token: string) => createHash("sha256").update(token).digest();
const live = (tx: Tx) =>
  tx`s.created_at > now() - interval '30 days' and s.last_seen_at > now() - interval '7 days'`;

async function currentToken() {
  return (await cookies()).get(sessionCookie(env().APP_URL))?.value;
}

/** The ID of the active person this browser is signed in as. Checked in the database every time. */
export async function sessionUserId(): Promise<string | null> {
  const token = await currentToken();
  if (!token) return null;
  const hash = hashToken(token);
  return withSystem(async (tx) => {
    const [row] = await tx`
      select s.user_id, s.last_seen_at < now() - interval '1 hour' as stale
      from sessions s join profiles p on p.id = s.user_id
      where s.token_hash = ${hash} and p.is_active and ${live(tx)}`;
    if (row?.stale) await tx`update sessions set last_seen_at = now() where token_hash = ${hash}`;
    return row?.user_id ?? null;
  });
}

/** Returns the person's ID when the password is right and the account is active. */
export async function checkPassword(email: string, password: string): Promise<string | null> {
  const [row] = await withSystem(
    (tx) => tx`select p.id, w.hash from profiles p join passwords w on w.user_id = p.id
               where lower(p.email) = ${email.toLowerCase()} and p.is_active`,
  );
  return (await passwordMatches(password, row?.hash)) ? row.id : null;
}

/** Always a new token, so one planted in the browser beforehand is worthless. */
export async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const old = await currentToken();
  await withSystem(async (tx) => {
    await tx`delete from sessions s where not (${live(tx)})`;
    if (old) await tx`delete from sessions where token_hash = ${hashToken(old)}`;
    await tx`insert into sessions (token_hash, user_id) values (${hashToken(token)}, ${userId})`;
  });
  const appUrl = env().APP_URL;
  (await cookies()).set(sessionCookie(appUrl), token, {
    ...cookieOptions(appUrl),
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  const token = await currentToken();
  if (token)
    await withSystem((tx) => tx`delete from sessions where token_hash = ${hashToken(token)}`);
  const appUrl = env().APP_URL;
  (await cookies()).set(sessionCookie(appUrl), "", { ...cookieOptions(appUrl), maxAge: 0 });
}
