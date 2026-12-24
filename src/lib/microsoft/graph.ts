import "server-only";
import { z } from "zod";
import { GRAPH_URL, type DriveKey } from "./app";
import { accessToken, MicrosoftError } from "./oauth";

/** Files are stored in the database, which takes up to 20 MB. */
export const MAX_REMOTE_BYTES = 15 * 1024 * 1024;

const id = z.string().regex(/^[\w!.,=~-]{1,300}$/);
/** Microsoft's own IDs. Anything else could change which address is called. */
export const graphId = (value: unknown) => {
  const parsed = id.safeParse(value);
  if (!parsed.success || /^\.+$/.test(parsed.data))
    throw new MicrosoftError("Choose the folder or file again.");
  return parsed.data;
};

const errorBody = z.object({ error: z.object({ code: z.string() }) });

function problem(status: number, code: string) {
  if (status === 401)
    return new MicrosoftError("Microsoft no longer accepts the sign-in. Connect again.", true, 401);
  if (status === 403)
    return new MicrosoftError(
      "Microsoft refused access. The connected account or this app does not have permission here.",
      false,
      403,
    );
  if (status === 404)
    return new MicrosoftError(
      "Microsoft could not find it. It was moved or deleted, or the account cannot see it.",
      false,
      404,
    );
  if (status === 409 || code === "nameAlreadyExists")
    return new MicrosoftError("A file with this name already exists there.", false, status);
  if (status === 423)
    return new MicrosoftError(
      "The file is open or locked by someone. Try again later.",
      false,
      423,
    );
  if (status === 507 || code === "quotaLimitReached")
    return new MicrosoftError("The storage there is full.", false, status);
  if (status === 429 || status >= 500)
    return new MicrosoftError(
      "Microsoft is busy right now. Try again in a few minutes.",
      false,
      status,
    );
  return new MicrosoftError(`Microsoft refused the request (${status}).`, false, status);
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function call(url: string, init: RequestInit, seconds = 30) {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(seconds * 1000),
      cache: "no-store",
    });
  } catch {
    throw new MicrosoftError("Microsoft could not be reached. Try again later.");
  }
}

/** One Graph request: renews the sign-in once and waits when Microsoft asks for it. */
async function request(key: DriveKey, path: string, init: RequestInit = {}) {
  const url = path.startsWith(`${GRAPH_URL}/`) ? path : `${GRAPH_URL}${path}`;
  let token = await accessToken(key);
  let renewed = false;
  for (let attempt = 0; ; attempt++) {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const response = await call(url, { ...init, headers });
    if (response.ok) return response;
    if (response.status === 401 && !renewed) {
      renewed = true;
      token = await accessToken(key, true);
      continue;
    }
    const wait = Number(response.headers.get("Retry-After") ?? 2);
    if ((response.status === 429 || response.status === 503) && attempt < 3 && wait <= 10) {
      await pause(wait * 1000);
      continue;
    }
    const body = errorBody.safeParse(await response.json().catch(() => null));
    throw problem(response.status, body.success ? body.data.error.code : "");
  }
}

async function json<T>(key: DriveKey, path: string, schema: z.ZodType<T>, init?: RequestInit) {
  const parsed = schema.safeParse(await (await request(key, path, init)).json().catch(() => null));
  if (!parsed.success) throw new MicrosoftError("Microsoft sent an answer this app cannot read.");
  return parsed.data;
}

/** Follows Microsoft's own "next page" addresses. Says so when there is more than was read. */
async function list<T>(key: DriveKey, path: string, item: z.ZodType<T>, pages = 10) {
  const page = z.object({ value: z.array(item), "@odata.nextLink": z.string().optional() });
  const items: T[] = [];
  let next: string | undefined = path;
  for (let i = 0; next && i < pages; i++) {
    const answer: z.infer<typeof page> = await json(key, next, page);
    items.push(...answer.value);
    next = answer["@odata.nextLink"];
    if (next && !next.startsWith(`${GRAPH_URL}/`))
      throw new MicrosoftError("Microsoft sent an answer this app cannot read.");
  }
  return { items, more: Boolean(next) };
}

const site = z.object({
  id: z.string(),
  webUrl: z.string(),
  displayName: z.string().optional(),
  name: z.string().optional(),
});
const toSite = (s: z.infer<typeof site>) => ({
  id: s.id,
  name: s.displayName || s.name || s.webUrl,
  url: s.webUrl,
});

/** Turns an address copied from the browser into the site it belongs to. */
export function siteAddress(text: string) {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.sharepoint\.com$/i.test(url.hostname))
    return null;
  const path = /^\/(?:sites|teams)\/[^/]+/i.exec(url.pathname)?.[0] ?? "";
  return { host: url.hostname.toLowerCase(), path };
}

export async function findSite(address: { host: string; path: string }) {
  return toSite(
    await json(
      "sharepoint",
      address.path ? `/sites/${address.host}:${address.path}` : `/sites/${address.host}`,
      site,
    ),
  );
}
export const getSite = async (siteId: string) =>
  toSite(await json("sharepoint", `/sites/${graphId(siteId)}`, site));

const drive = z.object({ id: z.string(), name: z.string().default("Files"), webUrl: z.string() });
export const listLibraries = async (siteId: string) =>
  (await list("sharepoint", `/sites/${graphId(siteId)}/drives`, drive)).items;
export const myDrive = () => json("onedrive", "/me/drive", drive);
export const getDrive = (key: DriveKey, driveId: string) =>
  json(key, `/drives/${graphId(driveId)}`, drive);

const driveItem = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number().default(0),
  webUrl: z.string().default(""),
  cTag: z.string().optional(),
  lastModifiedDateTime: z.string().optional(),
  folder: z.object({ childCount: z.number().optional() }).optional(),
  file: z.object({ mimeType: z.string().optional() }).optional(),
  parentReference: z.object({ id: z.string().optional(), path: z.string().optional() }).optional(),
});
export type DriveItem = z.infer<typeof driveItem>;

const itemPath = (driveId: string, itemId: string) =>
  `/drives/${graphId(driveId)}/items/${graphId(itemId)}`;

export const getItem = (key: DriveKey, driveId: string, itemId: string) =>
  itemId === "root"
    ? json(key, `/drives/${graphId(driveId)}/root`, driveItem)
    : json(key, itemPath(driveId, itemId), driveItem);

export const listFolder = (key: DriveKey, driveId: string, folderId: string) =>
  list(key, `${itemPath(driveId, folderId)}/children?$top=200`, driveItem, 5);

const version = z.object({
  id: z.string(),
  size: z.number().default(0),
  lastModifiedDateTime: z.string().optional(),
  lastModifiedBy: z
    .object({ user: z.object({ displayName: z.string().nullish() }).nullish() })
    .nullish(),
});
/** Newest first. The first one is the current file. */
export const listVersions = async (key: DriveKey, driveId: string, itemId: string) =>
  (await list(key, `${itemPath(driveId, itemId)}/versions`, version, 3)).items;

/** Reads a file, or an earlier version of it. The size is checked while reading as well. */
export async function downloadItem(
  key: DriveKey,
  driveId: string,
  itemId: string,
  versionId?: string,
) {
  const path = itemPath(driveId, itemId);
  // Following the redirect drops the sign-in header, as the pre-approved address requires.
  const response = await request(
    key,
    versionId ? `${path}/versions/${graphId(versionId)}/content` : `${path}/content`,
  );
  const tooLarge = () =>
    new MicrosoftError("This file is larger than 15 MB. Open it in Microsoft.");
  if (Number(response.headers.get("Content-Length") ?? 0) > MAX_REMOTE_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = response.body?.getReader();
    for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
      size += next.value.length;
      if (size > MAX_REMOTE_BYTES) {
        await reader!.cancel();
        throw tooLarge();
      }
      parts.push(next.value);
    }
  } catch (cause) {
    if (cause instanceof MicrosoftError) throw cause;
    throw new MicrosoftError("The download from Microsoft was interrupted. Try again.");
  }
  return Buffer.concat(parts);
}

/** SharePoint refuses some characters that are fine in this app. */
export const remoteName = (name: string) => {
  const dot = name.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const clean = stem
    .replace(/[\u0000-\u001f"*:<>?/\\|#%]/g, "-")
    .replace(/^[\s~$.]+|[\s.]+$/g, "")
    .slice(0, 150);
  return `${clean || "File"}${extension.replace(/[^.\w]/g, "")}`;
};

/** `replace` keeps the earlier file in Microsoft's version history. */
export async function uploadFile(
  key: DriveKey,
  target: { driveId: string; folderId: string },
  name: string,
  data: Buffer,
  existing: "rename" | "replace" | "fail",
): Promise<DriveItem> {
  const path = `${itemPath(target.driveId, target.folderId)}:/${encodeURIComponent(remoteName(name))}:/createUploadSession`;
  const { uploadUrl } = await json(key, path, z.object({ uploadUrl: z.url() }), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": existing } }),
  });
  // The address itself is the permission: Microsoft asks for no sign-in header here.
  const response = await call(
    uploadUrl,
    {
      method: "PUT",
      headers: { "Content-Range": `bytes 0-${data.length - 1}/${data.length}` },
      body: new Uint8Array(data),
    },
    90,
  );
  if (!response.ok) {
    const body = errorBody.safeParse(await response.json().catch(() => null));
    throw problem(response.status, body.success ? body.data.error.code : "");
  }
  const saved = driveItem.safeParse(await response.json().catch(() => null));
  if (!saved.success)
    throw new MicrosoftError("Microsoft did not confirm that the file was saved.");
  return saved.data;
}

const sharePointList = z.object({
  id: z.string(),
  displayName: z.string(),
  webUrl: z.string().default(""),
  list: z.object({ hidden: z.boolean().optional(), template: z.string().optional() }).optional(),
});
/** Ordinary lists only: a document library is also a list to Microsoft. */
export const listLists = async (siteId: string) =>
  (await list("sharepoint", `/sites/${graphId(siteId)}/lists`, sharePointList)).items.filter(
    (l) => !l.list?.hidden && l.list?.template === "genericList",
  );
export const getList = (siteId: string, listId: string) =>
  json("sharepoint", `/sites/${graphId(siteId)}/lists/${graphId(listId)}`, sharePointList);

const column = z.object({
  name: z.string(),
  displayName: z.string(),
  hidden: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  text: z.unknown().optional(),
  number: z.unknown().optional(),
  choice: z.unknown().optional(),
  dateTime: z.unknown().optional(),
});
export type ListColumn = z.infer<typeof column>;
export const listColumns = async (siteId: string, listId: string) =>
  (
    await list("sharepoint", `/sites/${graphId(siteId)}/lists/${graphId(listId)}/columns`, column)
  ).items.filter((c) => !c.hidden && !c.readOnly && (c.text || c.number || c.choice || c.dateTime));

const listItem = z.object({
  id: z.string(),
  createdDateTime: z.string().optional(),
  fields: z.record(z.string(), z.unknown()).default({}),
});
/** Asks Microsoft for the chosen columns only, so other answers never reach this app. */
export const listItems = (siteId: string, listId: string, columns: string[]) =>
  list(
    "sharepoint",
    `/sites/${graphId(siteId)}/lists/${graphId(listId)}/items?$top=500&$expand=fields($select=${columns.map((c) => encodeURIComponent(c)).join(",")})`,
    listItem,
    20,
  );
