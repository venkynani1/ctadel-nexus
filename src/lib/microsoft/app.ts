import "server-only";
import { appUrl } from "@/lib/app-url";
import { z } from "zod";
import { decrypt, encrypt } from "../crypto";
import { withSystem, type Tx } from "../db";

/** The two sign-ins. Each has its own account, permissions and saved tokens. */
export const DRIVES = {
  sharepoint: { key: "sharepoint", name: "SharePoint" },
  onedrive: { key: "onedrive", name: "OneDrive" },
} as const;
export type DriveKey = keyof typeof DRIVES;
export const isDriveKey = (v: unknown): v is DriveKey =>
  typeof v === "string" && Object.hasOwn(DRIVES, v);

/** The address changes only in tests, where a stand-in server answers for Microsoft. */
export const LOGIN_URL = process.env.MICROSOFT_LOGIN_URL ?? "https://login.microsoftonline.com";
export const GRAPH_URL = process.env.MICROSOFT_GRAPH_URL ?? "https://graph.microsoft.com/v1.0";

export type AppConfig = {
  tenantId: string;
  clientId: string;
  /** `selected`: only sites that IT approved for this app. `all`: every site the account can edit. */
  siteAccess: "selected" | "all";
};
export type AppRegistration = AppConfig & { clientSecret: string };

export const scopesFor = (key: DriveKey, access: AppConfig["siteAccess"]) =>
  [
    "openid",
    "profile",
    "offline_access",
    key === "onedrive"
      ? "Files.ReadWrite"
      : access === "all"
        ? "Sites.ReadWrite.All"
        : "Sites.Selected",
  ].join(" ");

export const callbackUrl = () => new URL("/integrations/microsoft/callback", appUrl()).toString();

/** Server only, and only after a permission check. */
export async function appRegistration(tx: Tx): Promise<AppRegistration | null> {
  const [row] = await tx`
    select i.config, c.ciphertext from integrations i
    join integration_credentials c on c.integration_key = i.key where i.key = 'microsoft'`;
  return row
    ? { ...(row.config as AppConfig), clientSecret: decrypt(row.ciphertext, "microsoft") }
    : null;
}

export const tokenBundle = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
});
export type TokenBundle = z.infer<typeof tokenBundle>;

export async function saveCredential(tx: Tx, key: string, text: string, hint: string | null) {
  await tx`insert into integration_credentials ${tx({
    integration_key: key,
    ciphertext: encrypt(text, key),
    hint,
  })} on conflict (integration_key) do update
    set ciphertext = excluded.ciphertext, hint = excluded.hint, updated_at = now()`;
}

export type DriveConfig = {
  /** Microsoft's IDs for the account and its organization, to notice a different account. */
  account?: string;
  scopes?: string;
  site?: { id: string; name: string; url: string };
};

export type IntegrationStatus = {
  key: string;
  name: string;
  status: "not_connected" | "connected" | "error";
  account_label: string | null;
  config: Record<string, unknown>;
  last_success_at: Date | null;
  last_error: string | null;
};

/** Status only. Nothing here comes from a credential except the last characters of the app secret. */
export async function integrationStatus() {
  return withSystem(async (tx) => {
    const rows = await tx<(IntegrationStatus & { hint: string | null })[]>`
      select i.key, i.name, i.status, i.account_label, i.config, i.last_success_at, i.last_error, c.hint
      from integrations i left join integration_credentials c on c.integration_key = i.key`;
    return Object.fromEntries(rows.map((r) => [r.key, r])) as Record<
      "microsoft" | "sharepoint" | "onedrive" | "microsoft_forms" | "ai",
      IntegrationStatus & { hint: string | null }
    >;
  });
}
