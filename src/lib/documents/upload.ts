import "server-only";
import { detectType, FileError, zipEntries } from "../source-file";
import type { FileType } from "./store";

/** Checks an uploaded document by its content and gives it a name that matches what it is. */
export function checkUpload(data: Buffer, name: string): { name: string; type: FileType } {
  const zip = data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])) ? zipEntries(data) : null;
  if (zip?.some((n) => /vbaProject\.bin$/i.test(n)))
    throw new FileError("This file holds macros. Save it without macros and upload it again.");
  const found = zip?.includes("ppt/presentation.xml") ? "pptx" : detectType(data, name);
  const type =
    ({ "image/png": "png", "image/jpeg": "jpg" } as Record<string, string>)[found ?? ""] ?? found;
  if (!["pdf", "docx", "xlsx", "pptx", "png", "jpg"].includes(type ?? ""))
    throw new FileError("Use a PDF, Word, Excel, PowerPoint, PNG or JPEG file.");
  const base = name
    .replace(/\.[^.]*$/, "")
    .replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
  return { name: `${base || "Document"}.${type}`, type: type as FileType };
}
