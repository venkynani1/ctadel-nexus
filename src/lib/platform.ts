import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The parts that differ between a Node server (Vercel, local work) and Cloudflare Workers.
 * vite.config.ts swaps this file for platform.workers.ts, so both must export the same names.
 */

/** A master file from the templates folder. */
export const readTemplate = (name: string): Promise<Buffer> =>
  readFile(path.join(process.cwd(), "templates", name));

/** The visitor's address. Vercel overwrites this header, so a visitor cannot make one up. */
export const visitorAddress = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

/** One set of database connections serves every request. */
export const SHARES_CONNECTIONS = true;
