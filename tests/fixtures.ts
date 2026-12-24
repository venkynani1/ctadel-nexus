import { burn } from "@kenjiuno/msgreader/lib/Burner.js";
import { TypeEnum } from "@kenjiuno/msgreader/lib/Reader.js";
import { strToU8, zipSync } from "fflate";

/** Small invented files, so no real document is kept in the repository. */
export const REQUIREMENT_TEXT = `Subject: FDE training for Example Account

Hi team,
We need Forward Deployed Engineer training for 20 people.
Topics: Python basics, Prompt engineering
Dates: mid January. Duration: 5 days.`;

export const docx = (paragraphs: string[]) =>
  Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      ),
      "_rels/.rels": strToU8(
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      "word/document.xml": strToU8(
        `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
          .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
          .join("")}</w:body></w:document>`,
      ),
    }),
  );

export function pdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj${o}endobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`, "latin1");
}

export const eml = Buffer.from(
  `From: a@example.test\r\nTo: b@example.test\r\nSubject: Java requirement\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<style>p{}</style><p>Java &amp; Spring for 12 people</p>\r\n--x\r\nContent-Type: application/pdf; name=toc.pdf\r\nContent-Disposition: attachment; filename=toc.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--x--\r\n`,
);

/** An Outlook message holding only a subject (0037) and a plain-text body (1000). */
export function msg(subject: string, body: string): Buffer {
  const stream = (name: string, data: Buffer) => ({
    name,
    type: TypeEnum.DOCUMENT,
    binaryProvider: () => new Uint8Array(data), // A copy: small Buffers share one memory pool.
    length: data.length,
  });
  return Buffer.from(
    burn([
      { name: "Root Entry", type: TypeEnum.ROOT, length: 0, children: [1, 2, 3] },
      stream("__properties_version1.0", Buffer.alloc(32)),
      stream("__substg1.0_0037001F", Buffer.from(subject, "utf16le")),
      stream("__substg1.0_1000001F", Buffer.from(body, "utf16le")),
    ]),
  );
}
