import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Tx } from "../db";
import { sendCopiesLater } from "../microsoft/copies";

export const CONTENT_TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
};
export type FileType = keyof typeof CONTENT_TYPES;

export const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Saves a file once and returns its path. Files are never changed afterwards. */
export async function storeFile(tx: Tx, folder: string, name: string, data: Buffer) {
  const path = `${folder}/${randomUUID()}/${name}`;
  await tx`insert into stored_files (path, data) values (${path}, ${data})`;
  return path;
}

export async function storeDocument(
  tx: Tx,
  file: { name: string; data: Buffer },
  record: {
    kind:
      | "vendor_quotation"
      | "trainer_profile"
      | "trainer_evaluation"
      | "training_feedback"
      | "monthly_excel"
      | "monthly_powerpoint"
      | "annual_excel"
      | "annual_powerpoint";
    course_title?: string;
    created_by: string;
    account_id?: string | null;
    vendor_id?: string | null;
    trainer_id?: string | null;
    evaluation_id?: string;
    feedback_id?: string;
    report_run_id?: string;
  },
) {
  const extension = file.name.split(".").pop() as keyof typeof CONTENT_TYPES;
  const path = await storeFile(tx, record.kind, file.name, file.data);
  const [saved] = await tx`insert into documents ${tx({
    ...record,
    file_name: file.name,
    storage_path: path,
    content_type: CONTENT_TYPES[extension],
    size_bytes: file.data.length,
    sha256: sha256(file.data),
  })} returning id`;
  sendCopiesLater();
  return saved.id as string;
}

/** Browsers show these themselves. Everything else is only offered as a download. */
export const canPreview = (contentType: string) =>
  [CONTENT_TYPES.pdf, CONTENT_TYPES.png, CONTENT_TYPES.jpg].includes(contentType);

export function download(name: string, type: string, data: Uint8Array, inline = false) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
