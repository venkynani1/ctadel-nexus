import "server-only";
import MsgReaderModule from "@kenjiuno/msgreader";
import { unzipSync } from "fflate";
import mammoth from "mammoth";
import PostalMime from "postal-mime";
import readExcelFile from "read-excel-file/node";
import { extractText, getDocumentProxy } from "unpdf";
import type { AiInput } from "./ai/client";
import { FILE_TOO_LARGE, MAX_FILE_BYTES } from "./utils";

export const MAX_TEXT = 60_000;
export const ACCEPTED = ".pdf,.docx,.xlsx,.eml,.msg,.txt,.png,.jpg,.jpeg,.webp";

/** A problem with the file, worded for the person who uploaded it. */
export class FileError extends Error {}

export type SourceFile = { input: AiInput; text: string; notes: string[] };

const starts = (b: Buffer, ...bytes: number[]) => bytes.every((v, i) => b[i] === v);

/** The type comes from the content. The name only separates formats that share a container. */
export function detectType(data: Buffer, name: string) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (starts(data, 0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (starts(data, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(data, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(data, 0x52, 0x49, 0x46, 0x46) && data.toString("latin1", 8, 12) === "WEBP")
    return "image/webp";
  if (starts(data, 0xd0, 0xcf, 0x11, 0xe0) && ext === "msg") return "msg";
  if (starts(data, 0x50, 0x4b, 0x03, 0x04)) {
    const names = zipEntries(data);
    if (names.includes("word/document.xml")) return "docx";
    if (names.includes("xl/workbook.xml")) return "xlsx";
  }
  if ((ext === "eml" || ext === "txt") && !data.subarray(0, 4096).includes(0)) return ext;
  return null;
}

/** Lists a zip without unpacking it, and refuses one that would unpack to something huge. */
export function zipEntries(data: Buffer): string[] {
  const names: string[] = [];
  let total = 0;
  try {
    unzipSync(data, {
      filter: (f) => {
        names.push(f.name);
        total += f.originalSize;
        return false;
      },
    });
  } catch {
    throw new FileError("This file is damaged or protected by a password.");
  }
  if (total > 100 * 1024 * 1024 || names.length > 5000)
    throw new FileError("This file is too large once unpacked.");
  return names;
}

const stripHtml = (html: string) =>
  html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

function emailText(subject = "", body = "", attachments: string[] = []) {
  return {
    text: `Subject: ${subject}\n\n${body}`,
    notes: attachments.length
      ? [
          `The email's attachments were not read: ${attachments.join(", ")}. Upload one separately if it holds the details.`,
        ]
      : [],
  };
}

export async function readSource(data: Buffer, name: string): Promise<SourceFile> {
  if (data.length === 0) throw new FileError("This file is empty.");
  if (data.length > MAX_FILE_BYTES) throw new FileError(FILE_TOO_LARGE);
  const type = detectType(data, name);
  if (!type)
    throw new FileError(
      "This file type is not supported. Use PDF, Word, Excel, an email file, text or an image.",
    );
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp")
    return {
      input: { image: { mediaType: type, data: data.toString("base64") } },
      text: "",
      notes: [],
    };

  let text = "";
  let notes: string[] = [];
  try {
    if (type === "pdf") {
      const pdf = await getDocumentProxy(new Uint8Array(data));
      text = (await extractText(pdf, { mergePages: true })).text;
      if (text.replace(/\s/g, "").length < 40)
        return { input: { pdf: data.toString("base64") }, text: "", notes: [] };
    } else if (type === "docx") {
      text = stripHtml((await mammoth.convertToHtml({ buffer: data })).value);
    } else if (type === "xlsx") {
      const sheets = await readExcelFile(data);
      text = sheets
        .map(({ sheet, data: rows }) => {
          const lines = rows
            .filter((row) => row.some((c) => c !== null))
            .map((row) =>
              row
                .map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : (c ?? "")))
                .join("\t")
                .trimEnd(),
            );
          return lines.length ? `Sheet: ${sheet}\n${lines.join("\n")}` : "";
        })
        .filter(Boolean)
        .join("\n\n");
    } else if (type === "eml") {
      const mail = await PostalMime.parse(data);
      ({ text, notes } = emailText(
        mail.subject,
        mail.text || stripHtml(mail.html ?? ""),
        mail.attachments.flatMap((a) =>
          a.disposition === "attachment" ? [a.filename ?? "unnamed"] : [],
        ),
      ));
    } else if (type === "msg") {
      const Reader = ((MsgReaderModule as unknown as { default?: unknown }).default ??
        MsgReaderModule) as typeof MsgReaderModule;
      const mail = new Reader(new Uint8Array(data).buffer as ArrayBuffer).getFileData();
      if (mail.error) throw new Error(mail.error);
      ({ text, notes } = emailText(
        mail.subject,
        mail.body || stripHtml(mail.bodyHtml ?? ""),
        (mail.attachments ?? []).flatMap((a) =>
          a.attachmentHidden ? [] : [a.fileName ?? "unnamed"],
        ),
      ));
    } else {
      text = data.toString("utf8");
    }
  } catch (error) {
    if (error instanceof FileError) throw error;
    throw new FileError(
      "This file could not be read. It may be damaged or protected by a password.",
    );
  }
  text = text
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) throw new FileError("No text was found in this file.");
  if (text.length > MAX_TEXT)
    throw new FileError("This file holds too much text. Paste only the part with the requirement.");
  return { input: { text }, text, notes };
}
