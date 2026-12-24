import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env } from "../env";
import { cookieOptions } from "./cookies";

/** Auth client bound to the visitor's session cookies. */
export async function sessionClient() {
  const store = await cookies();
  return createServerClient(env().SUPABASE_URL, env().SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: cookieOptions(env().APP_URL),
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. src/proxy.ts refreshes them instead.
        }
      },
    },
  });
}

const stateless = { auth: { persistSession: false, autoRefreshToken: false } };

/** Checks a password without touching the visitor's session. */
export function passwordCheckClient() {
  return createClient(env().SUPABASE_URL, env().SUPABASE_PUBLISHABLE_KEY, stateless);
}

/** Holds the secret key. Only call after a permission check. */
export function adminClient() {
  return createClient(env().SUPABASE_URL, env().SUPABASE_SECRET_KEY, stateless);
}
