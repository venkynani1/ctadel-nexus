import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

/** The cleared master files. They are part of the release, so an upload can never replace them. */
export const templateFile = (name: string) => readFile(path.join(process.cwd(), "templates", name));

const escape = (value: string) =>
  value
    // Characters that XML does not allow would make Word report a damaged file.
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');

/** Fills {{name}} markers. An unknown marker is a fault, never a blank in the document. */
export function fill(xml: string, values: Record<string, string>) {
  return xml.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    if (!(name in values)) throw new Error(`No value for template marker ${name}`);
    return escape(values[name]);
  });
}

/** Repeats the smallest element of this kind that holds the marker, once for each set of values. */
export function repeat(
  xml: string,
  element: "w:p" | "w:tr",
  marker: string,
  rows: Record<string, string>[],
) {
  let from = 0;
  for (;;) {
    const at = xml.indexOf(`{{${marker}}}`, from);
    if (at < 0) return xml;
    const start = Math.max(
      xml.lastIndexOf(`<${element} `, at),
      xml.lastIndexOf(`<${element}>`, at),
    );
    const end = xml.indexOf(`</${element}>`, at) + element.length + 3;
    const block = xml.slice(start, end);
    const filled = rows.map((r) => fill(block, r)).join("");
    xml = xml.slice(0, start) + filled + xml.slice(end);
    from = start + filled.length;
  }
}

/** Changes only the document text and the file's author and dates. Every other part stays as it was. */
export async function fillDocx(name: string, edit: (xml: string) => string): Promise<Buffer> {
  const files = unzipSync(await templateFile(name));
  files["word/document.xml"] = strToU8(edit(strFromU8(files["word/document.xml"])));
  files["docProps/core.xml"] = strToU8(
    fill(strFromU8(files["docProps/core.xml"]), {
      now: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    }),
  );
  return Buffer.from(zipSync(files));
}

/** A file name that Windows, SharePoint and Outlook all accept. */
export function fileName(parts: string[], ending: string) {
  const clean = parts.map((p) =>
    p
      .replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80)
      .replace(/[. ]+$/, ""),
  );
  return `${clean.filter(Boolean).join("_")}_${ending}`;
}
