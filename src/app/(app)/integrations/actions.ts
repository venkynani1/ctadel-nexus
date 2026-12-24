"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { canEncrypt, encrypt } from "@/lib/crypto";
import { withSystem, withUser } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import {
  appRegistration,
  DRIVES,
  integrationStatus,
  isDriveKey,
  saveCredential,
  type AppConfig,
  type DriveConfig,
  type DriveKey,
} from "@/lib/microsoft/app";
import { PURPOSES, type Purpose } from "@/lib/microsoft/copies";
import {
  findSite,
  getDrive,
  getItem,
  getList,
  getSite,
  graphId,
  listColumns,
  siteAddress,
  uploadFile,
} from "@/lib/microsoft/graph";
import { MicrosoftError, startSignIn } from "@/lib/microsoft/oauth";
import { checkWorkbook, synchronize, testDrive, workbookSources } from "@/lib/microsoft/sync";
import { formMapping, pullResponses } from "@/lib/microsoft/forms";
import { FileError } from "@/lib/source-file";
import { appUrl } from "@/lib/app-url";
import { cookieOptions } from "@/lib/cookies";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { SIGN_IN_COOKIE } from "./sign-in-cookie";

const PATH = "/integrations";
const manager = () => requirePermission("integrations", "manage");
const drive = (key: unknown): DriveKey => {
  if (!isDriveKey(key)) throw new Error("Unknown service.");
  return key;
};
/** Problems a person can solve become a message. Anything else is a fault. */
const explain = (cause: unknown): FormState => ({
  error:
    cause instanceof MicrosoftError || cause instanceof FileError
      ? cause.message
      : databaseMessage(cause),
});

// The app registration ----------------------------------------------------

const registration = z.object({
  tenantId: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(
      z.guid(
        "Enter the Directory (tenant) ID. It looks like 1234abcd-12ab-34cd-56ef-1234567890ab.",
      ),
    ),
  clientId: z.string().trim().toLowerCase().pipe(z.guid("Enter the Application (client) ID.")),
  clientSecret: z.string().trim().max(300),
  siteAccess: z.enum(["selected", "all"]),
});

export async function saveRegistration(_: FormState, data: FormData): Promise<FormState> {
  const user = await manager();
  if (!canEncrypt())
    return { error: "Set CREDENTIALS_KEY on the server first. The deployment guide explains how." };
  const parsed = registration.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { clientSecret, ...config } = parsed.data;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(clientSecret))
    return { error: "That is the secret's ID. Copy the text in the Value column instead." };
  const before = (await integrationStatus()).microsoft;
  const old = before.config as Partial<AppConfig>;
  const sameApp = old.tenantId === config.tenantId && old.clientId === config.clientId;
  // A saved secret is never used for another app.
  if (!clientSecret && !(sameApp && before.hint)) return { error: "Enter the client secret." };
  await withSystem(async (tx) => {
    if (clientSecret) await saveCredential(tx, "microsoft", clientSecret, clientSecret.slice(-4));
    // Sign-ins belong to one app registration, so they cannot move to another.
    if (!sameApp) {
      await tx`delete from integration_credentials where integration_key in ('sharepoint', 'onedrive')`;
      await tx`update integrations set status = 'not_connected', last_error = null
               where key in ('sharepoint', 'onedrive')`;
    }
  });
  await withUser(user.id, async (tx) => {
    await tx`update integrations set status = 'connected', config = ${tx.json(config)}, last_error = null
             where key = 'microsoft'`;
    await tx`select write_audit('microsoft_app_saved', 'integrations', 'microsoft', '{}')`;
  });
  revalidatePath(PATH, "layout");
  return { success: "Saved. Now connect SharePoint or OneDrive to check that it works." };
}

export async function removeRegistration(): Promise<FormState> {
  const user = await manager();
  await withSystem(
    (tx) => tx`delete from integration_credentials
               where integration_key in ('microsoft', 'sharepoint', 'onedrive')`,
  );
  await withUser(user.id, async (tx) => {
    await tx`update integrations set status = 'not_connected', last_error = null,
               config = case when key = 'microsoft' then '{}' else config end
             where key in ('microsoft', 'sharepoint', 'onedrive')`;
    await tx`select write_audit('microsoft_app_removed', 'integrations', 'microsoft', '{}')`;
  });
  revalidatePath(PATH, "layout");
  return { success: "Removed. The secret and both sign-ins are deleted from this app." };
}

// Connections -------------------------------------------------------------

export async function connect(service: string): Promise<FormState> {
  const user = await manager();
  const key = drive(service);
  const app = await withSystem(appRegistration);
  if (!app) return { error: "Save the Microsoft app registration first." };
  const { url, saved } = startSignIn(app, key, user.id);
  (await cookies()).set(
    SIGN_IN_COOKIE,
    encrypt(JSON.stringify(saved), SIGN_IN_COOKIE).toString("base64url"),
    { ...cookieOptions(appUrl()), path: "/integrations/microsoft", maxAge: 600 },
  );
  redirect(url);
}

export async function testConnection(service: string): Promise<FormState> {
  await manager();
  const key = drive(service);
  let problem: MicrosoftError | null = null;
  try {
    await testDrive(key);
  } catch (cause) {
    if (!(cause instanceof MicrosoftError)) throw cause;
    problem = cause;
  }
  await withSystem(
    (tx) => tx`update integrations set last_error = ${problem?.message ?? null},
                 last_success_at = case when ${!problem} then now() else last_success_at end
               where key = ${key}`,
  );
  revalidatePath(PATH, "layout");
  return problem ? { error: problem.message } : { success: "The connection works." };
}

export async function disconnect(service: string): Promise<FormState> {
  const user = await manager();
  const key = drive(service);
  await withSystem((tx) => tx`delete from integration_credentials where integration_key = ${key}`);
  await withUser(user.id, async (tx) => {
    await tx`update integrations set status = 'not_connected', last_error = null where key = ${key}`;
    await tx`select write_audit('microsoft_disconnected', 'integrations', ${key}, '{}')`;
  });
  revalidatePath(PATH, "layout");
  return {
    success:
      "Disconnected. The saved sign-in is deleted. Your folder choices are kept for the next time.",
  };
}

export async function chooseSite(_: FormState, data: FormData): Promise<FormState> {
  const user = await manager();
  const typed = String(data.get("address") ?? "").trim();
  const address = siteAddress(typed);
  // An administrator who approved one site has its ID at hand, and it works without a search.
  const isId = /^[a-z0-9-]+\.sharepoint\.com(,[0-9a-f-]{36}){2}$/i.test(typed);
  if (!address && !isId)
    return {
      error: "Paste the site's address, such as https://yourcompany.sharepoint.com/sites/Training.",
    };
  try {
    const site = address ? await findSite(address) : await getSite(typed);
    await withUser(user.id, async (tx) => {
      await tx`update integrations set config = config || ${tx.json({ site })}, last_success_at = now(),
                 last_error = null where key = 'sharepoint'`;
    });
  } catch (cause) {
    if (cause instanceof MicrosoftError && [403, 404].includes(cause.status))
      return {
        error:
          "Microsoft does not let this app open that site. Check the address, that your account can open it, and that IT approved this app for it.",
      };
    return explain(cause);
  }
  revalidatePath(PATH, "layout");
  return { success: "Site chosen. Next, choose the folders for your files." };
}

// Folders and files -------------------------------------------------------

export async function saveFolder(
  service: string,
  driveId: string,
  folderId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await manager();
  const key = drive(service);
  const purpose = String(data.get("purpose")) as Purpose;
  if (!Object.hasOwn(PURPOSES, purpose)) return { error: "Choose what the folder is for." };
  try {
    const [library, folder] = [await getDrive(key, driveId), await getItem(key, driveId, folderId)];
    if (!folder.folder) return { error: "Choose a folder, not a file." };
    const parent = decodeURIComponent(folder.parentReference?.path?.split("root:")[1] ?? "");
    const label = [library.name, ...parent.split("/"), folderId === "root" ? "" : folder.name]
      .filter(Boolean)
      .join(" / ");
    const row = {
      purpose,
      integration_key: key,
      drive_id: library.id,
      folder_id: folder.id,
      label,
    };
    await withUser(
      user.id,
      (tx) => tx`insert into storage_locations ${tx(row)} on conflict (purpose) do update
        set integration_key = excluded.integration_key, drive_id = excluded.drive_id,
            folder_id = excluded.folder_id, label = excluded.label`,
    );
    revalidatePath(PATH, "layout");
    return { success: `${PURPOSES[purpose].name}: new files are saved to ${label} from now on.` };
  } catch (cause) {
    return explain(cause);
  }
}

export async function stopSaving(purpose: string): Promise<FormState> {
  const user = await manager();
  await withUser(user.id, (tx) => tx`delete from storage_locations where purpose = ${purpose}`);
  revalidatePath(PATH, "layout");
  return { success: "New files are no longer copied there. Files already saved stay." };
}

export async function watchWorkbook(
  service: string,
  driveId: string,
  itemId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await manager();
  const key = drive(service);
  const kind = String(data.get("kind")) as WorkbookKind;
  if (!Object.hasOwn(WORKBOOK_NAMES, kind)) return { error: "Choose which workbook this is." };
  try {
    const item = await getItem(key, driveId, itemId);
    if (!item.file || !/\.xlsx$/i.test(item.name)) return { error: "Choose an Excel .xlsx file." };
    await withUser(
      user.id,
      (tx) => tx`
        insert into workbook_sources (workbook_id, integration_key, drive_id, item_id, file_name, web_url)
        select id, ${key}, ${graphId(driveId)}, ${item.id}, ${item.name}, ${item.webUrl}
        from master_workbooks where kind = ${kind}
        on conflict (workbook_id) do update set integration_key = excluded.integration_key,
          drive_id = excluded.drive_id, item_id = excluded.item_id, file_name = excluded.file_name,
          web_url = excluded.web_url, last_content_tag = null, last_checked_at = null`,
    );
    revalidatePath(PATH, "layout");
    return {
      success: `${item.name} is now the ${WORKBOOK_NAMES[kind]} source. The next synchronization compares it with your data.`,
    };
  } catch (cause) {
    return explain(cause);
  }
}

export async function stopWatching(workbookId: string): Promise<FormState> {
  const user = await manager();
  await withUser(
    user.id,
    (tx) => tx`delete from workbook_sources where workbook_id = ${z.uuid().parse(workbookId)}`,
  );
  revalidatePath(PATH, "layout");
  return { success: "This file is no longer checked." };
}

/** Compares the file right away, even if it was compared before. */
export async function compareNow(workbookId: string): Promise<FormState> {
  await manager();
  const user = await requirePermission("master_data", "manage");
  let version: string | null;
  try {
    const source = (await workbookSources()).find((s) => s.workbook_id === workbookId);
    if (!source) return { error: "This file is no longer checked." };
    const result = await checkWorkbook(source, user.id, true);
    version = result.version;
  } catch (cause) {
    return explain(cause);
  }
  revalidatePath(PATH, "layout");
  if (!version) return { success: "This file is the same as the active version." };
  redirect(`/master-data/${version}`);
}

export async function uploadRemote(
  service: string,
  driveId: string,
  folderId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await manager();
  const key = drive(service);
  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the file first." };
  if (file.size > MAX_FILE_BYTES) return { error: FILE_TOO_LARGE };
  try {
    const item = await uploadFile(
      key,
      { driveId, folderId },
      file.name,
      Buffer.from(await file.arrayBuffer()),
      "fail",
    );
    await withUser(
      user.id,
      (tx) =>
        tx`select write_audit('microsoft_upload', 'integrations', ${key}, ${tx.json({ file: item.name })})`,
    );
    revalidatePath(`${PATH}/${key}/files`);
    return { success: `${item.name} is uploaded.` };
  } catch (cause) {
    return explain(cause);
  }
}

// Forms -------------------------------------------------------------------

export async function saveForm(listId: string, _: FormState, data: FormData): Promise<FormState> {
  const user = await manager();
  const site = ((await integrationStatus()).sharepoint.config as DriveConfig).site;
  if (!site) return { error: "Choose the SharePoint site first." };
  const picked = (name: string) => String(data.get(name) ?? "") || null;
  try {
    const [list, columns] = [await getList(site.id, listId), await listColumns(site.id, listId)];
    const parsed = formMapping.safeParse({
      siteId: site.id,
      listId: list.id,
      url: list.webUrl,
      columns: {
        training: picked("training"),
        admin: picked("admin"),
        material: picked("material"),
        trainer: picked("trainer"),
        overall: picked("overall"),
        submitted: picked("submitted"),
        comments: data.getAll("comments").map(String),
      },
    });
    if (!parsed.success)
      return { error: "Choose a column for the training name and for each of the three scores." };
    const c = parsed.data.columns;
    const single = [c.training, c.admin, c.material, c.trainer, c.overall, c.submitted].filter(
      (v) => v !== null,
    );
    const known = new Set(columns.map((x) => x.name));
    if ([...single, ...c.comments].some((name) => !known.has(name)))
      return { error: "The list has changed. Open this page again." };
    if (new Set(single).size < single.length)
      return { error: "Each part of the form needs its own column." };
    await withUser(user.id, async (tx) => {
      const mapping = tx.json(parsed.data);
      await tx`insert into forms_connections (name, external_form_id, mapping)
               values (${list.displayName}, ${`${site.id}|${list.id}`}, ${mapping})
               on conflict (external_form_id) do update
               set name = excluded.name, mapping = excluded.mapping, active = true`;
      await tx`update integrations set status = 'connected', last_error = null where key = 'microsoft_forms'`;
    });
    const r = await pullResponses();
    await withSystem(
      (tx) => tx`update integrations set last_success_at = now() where key = 'microsoft_forms'`,
    );
    revalidatePath(PATH, "layout");
    return {
      success: `Saved. ${r.added} new ${r.added === 1 ? "response was" : "responses were"} read. Open Training Feedback to link them to a training.`,
    };
  } catch (cause) {
    return explain(cause);
  }
}

export async function removeForm(id: string): Promise<FormState> {
  const user = await manager();
  await withUser(user.id, async (tx) => {
    await tx`update forms_connections set active = false where id = ${z.uuid().parse(id)}`;
    await tx`update integrations set status = 'not_connected', last_error = null
             where key = 'microsoft_forms' and not exists (select 1 from forms_connections where active)`;
  });
  revalidatePath(PATH, "layout");
  return { success: "This form is no longer read. Responses already here are kept." };
}

// Synchronization ---------------------------------------------------------

export async function syncNow(): Promise<FormState> {
  await manager();
  const results = await synchronize(false);
  revalidatePath("/", "layout");
  if (!results.length) return { error: "Connect SharePoint or OneDrive first." };
  const text = results
    .map(
      (r) =>
        `${r.key === "microsoft_forms" ? "Microsoft Forms" : DRIVES[r.key].name}: ${r.message}`,
    )
    .join(" ");
  return results.every((r) => r.ok) ? { success: text } : { error: text };
}

export async function setDaily(on: boolean): Promise<FormState> {
  const user = await manager();
  if (on && !process.env.CRON_SECRET)
    return { error: "Set CRON_SECRET on the server first. The deployment guide explains how." };
  await withSystem(
    (
      tx,
    ) => tx`insert into app_settings (key, value, updated_by) values ('daily_sync', ${tx.json(on)}, ${user.id})
               on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
  );
  await withUser(
    user.id,
    (tx) =>
      tx`select write_audit(${on ? "daily_sync_on" : "daily_sync_off"}, 'integrations', null, '{}')`,
  );
  revalidatePath(PATH, "layout");
  return { success: on ? "Daily synchronization is on." : "Daily synchronization is off." };
}
