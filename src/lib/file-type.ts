import { unzipSync } from "fflate";

/** A problem with the file, worded for the person who uploaded it. */
export class FileError extends Error {
  readonly kind = "shown";
}

const starts = (b: Uint8Array, ...bytes: number[]) => bytes.every((v, i) => b[i] === v);

/** The type comes from the content. The name only separates formats that share a container. */
export function detectType(data: Uint8Array, name: string) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (starts(data, 0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (starts(data, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(data, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(data, 0x52, 0x49, 0x46, 0x46) && starts(data.subarray(8), 0x57, 0x45, 0x42, 0x50))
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
export function zipEntries(data: Uint8Array): string[] {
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

/** Only this file's bytes, for packages that take an ArrayBuffer. */
export const arrayBuffer = (data: Uint8Array) =>
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;

export function base64(data: Uint8Array) {
  let text = "";
  for (let i = 0; i < data.length; i += 0x8000)
    text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
