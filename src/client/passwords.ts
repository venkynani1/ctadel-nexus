import { newPassword, temporaryPassword } from "@/lib/password";
import type { FormState } from "@/lib/utils";
import { fields, post, refresh, safely, settle, type Answer } from "./api";
import { inBackground } from "./background";
import { navigate } from "./router";

type Settings = { kdf: string; error?: string };

/** The password itself never leaves this device: only what scrypt makes of it does. */
export const signIn = (_: FormState, data: FormData): Promise<FormState> =>
  safely(async () => {
    const email = String(data.get("email")).trim().toLowerCase();
    const settings = await post<Settings>("sign-in-settings", new URLSearchParams({ email }));
    if (settings.error) return { error: settings.error };
    const key = await inBackground("passwordKey", String(data.get("password")), settings.kdf);
    return settle(await post<Answer>("sign-in", new URLSearchParams({ email, key })));
  });

export async function signOut() {
  await post("sign-out", "").catch(() => {});
  navigate("/login", { replace: true });
}

export const changePassword = (_: FormState, data: FormData): Promise<FormState> =>
  safely(async () => {
    const [current, password, repeat] = ["current", "password", "repeat"].map((n) =>
      String(data.get(n) ?? ""),
    );
    if (!current) return { error: "Enter your current password." };
    const checked = newPassword.safeParse(password);
    if (!checked.success) return { error: checked.error.issues[0].message };
    if (password !== repeat) return { error: "The new passwords do not match." };
    if (password === current) return { error: "Choose a password you have not just used." };
    const { kdf } = await post<Settings>("password-settings", "");
    const key = await inBackground("passwordKey", current, kdf);
    const hash = await inBackground("passwordHash", password);
    return settle(await post<Answer>("change-password", new URLSearchParams({ key, hash })));
  });

/** Temporary passwords are made here, shown once and never sent or kept as they are. */
export const createUser = (_: FormState, data: FormData): Promise<FormState> =>
  safely(async () => {
    const password = temporaryPassword();
    const hash = await inBackground("passwordHash", password);
    const answer = await post<Answer>("do/create-user", fields(data, { hash }));
    if (answer.error) return { error: answer.error };
    refresh();
    return {
      success: `${String(data.get("fullName")).trim()} can sign in with the temporary password ${password} and must change it. Copy it now: it is not shown again.`,
    };
  });
export const resetPassword = (id: string) => (): Promise<FormState> =>
  safely(async () => {
    const password = temporaryPassword();
    const hash = await inBackground("passwordHash", password);
    const answer = await post<Answer>("do/reset-password", new URLSearchParams({ id, hash }));
    if (answer.error) return { error: answer.error };
    refresh();
    return {
      success: `Temporary password for ${answer.name}: ${password}. Copy it now: it is not shown again.`,
    };
  });
