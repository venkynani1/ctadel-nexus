import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Tx } from "../db";

const CONTENT_TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Keeps an uploaded workbook or logo and returns its path. Files are never changed afterwards. */
export async function storeFile(tx: Tx, folder: string, name: string, data: Buffer) {
  const path = `${folder}/${randomUUID()}/${name}`;
  await tx`insert into stored_files (path, data) values (${path}, ${data})`;
  return path;
}

export function download({ name, data }: { name: string; data: Uint8Array }) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": CONTENT_TYPES[name.split(".").pop() as keyof typeof CONTENT_TYPES],
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
