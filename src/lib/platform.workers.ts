/// <reference types="vite/types/importMeta.d.ts" />
import "server-only";

/** Cloudflare Workers version of platform.ts. Keep the exports the same. */

// Workers have no project folder to read from, so the files are built into the server code.
// They are loaded only when a document needs them, and are never public.
const files = import.meta.glob<string>("../../templates/**/*", {
  query: "?url&inline",
  import: "default",
});

export async function readTemplate(name: string): Promise<Buffer> {
  const load = files[`../../templates/${name}`];
  if (!load) throw new Error(`No template file ${name}`);
  const url = await load();
  const comma = url.indexOf(",");
  const body = url.slice(comma + 1);
  return url.slice(0, comma).endsWith(";base64")
    ? Buffer.from(body, "base64")
    : Buffer.from(decodeURIComponent(body));
}

/** Cloudflare sets this itself. X-Forwarded-For would start with whatever the visitor sent. */
export const visitorAddress = (headers: Headers) => headers.get("cf-connecting-ip") ?? "unknown";

/** A connection belongs to the request that opened it, so requests cannot share them. */
export const SHARES_CONNECTIONS = false;
