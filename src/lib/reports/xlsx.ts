import { strToU8, zipSync } from "fflate";

/**
 * A small Excel writer. The packages for Node either lack filters and conditional formats or are no
 * longer maintained, and a report needs both, with formulas that already show their result.
 */
const FONT = "Calibri";
const STYLES = {
  text: {},
  title: { size: 18, bold: true, color: "1E2A5E" },
  subtitle: { color: "6B7280" },
  section: { size: 13, bold: true, color: "1E2A5E" },
  head: { bold: true, color: "FFFFFF", fill: "1E2A5E", border: true, wrap: true, middle: true },
  cell: { border: true, wrap: true },
  strong: { border: true, wrap: true, bold: true },
  number: { border: true, format: 1, center: true },
  percent: { border: true, format: 9, center: true },
  score: { border: true, format: 2, center: true },
  date: { border: true, format: 164, center: true },
  month: { border: true, format: 165, center: true },
  totalText: { border: true, bold: true, fill: "EBF1FB" },
  total: { border: true, bold: true, fill: "EBF1FB", format: 1, center: true },
  totalPercent: { border: true, bold: true, fill: "EBF1FB", format: 9, center: true },
} satisfies Record<string, Style>;
type Style = {
  size?: number;
  bold?: boolean;
  color?: string;
  fill?: string;
  border?: boolean;
  wrap?: boolean;
  middle?: boolean;
  center?: boolean;
  format?: number;
};
export type StyleName = keyof typeof STYLES;
const STYLE_NAMES = Object.keys(STYLES) as StyleName[];

/** Fill and text colour for a status, as in the presentation. */
const TONES = {
  completed: ["E5F5EE", "1E8E5A"],
  ongoing: ["E7F0FC", "1C6FD6"],
  scheduled: ["E7F0FC", "1C6FD6"],
  wip: ["FBF2DF", "8A6508"],
  cancelled: ["FBEAE8", "C0392B"],
  good: ["E5F5EE", "1E8E5A"],
  bad: ["FBEAE8", "C0392B"],
} as const;
export type Tone = keyof typeof TONES;
const TONE_NAMES = Object.keys(TONES) as Tone[];

export type Cell = {
  value: string | number | null;
  style?: StyleName;
  /** Without the equals sign. `value` is the result, for programs that do not recalculate. */
  formula?: string;
};
export type Sheet = {
  name: string;
  widths: number[];
  rows: (Cell | null)[][];
  /** The heading row that stays in view, counted from 1. */
  freeze?: number;
  /** For example "A5:R81". */
  filter?: string;
  /** Colours the cells of a range that equal a text. */
  tones?: { range: string; when: Partial<Record<Tone, string>> }[];
  links?: { cell: string; to: string }[];
};

const escape = (v: string) =>
  v
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
/** Excel counts days from 30 December 1899. */
export const dateNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + 25_569;

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function stylesXml() {
  const styles = STYLE_NAMES.map((n) => STYLES[n] as Style);
  const fonts = styles.map(
    (s) =>
      `<font>${s.bold ? "<b/>" : ""}<sz val="${s.size ?? 11}"/><color rgb="FF${s.color ?? "1F2937"}"/><name val="${FONT}"/><family val="2"/></font>`,
  );
  const fills = styles.map((s) =>
    s.fill
      ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`
      : '<fill><patternFill patternType="none"/></fill>',
  );
  const side = (n: string) => `<${n} style="thin"><color rgb="FFD9DEE8"/></${n}>`;
  const xfs = styles.map(
    (s, i) =>
      `<xf numFmtId="${s.format ?? 0}" fontId="${i}" fillId="${s.fill ? i + 2 : 0}" borderId="${s.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${s.middle ? "center" : "top"}"${s.center ? ' horizontal="center"' : ""}${s.wrap ? ' wrapText="1"' : ""}/></xf>`,
  );
  const dxfs = TONE_NAMES.map(
    (t) =>
      `<dxf><font><b/><color rgb="FF${TONES[t][1]}"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF${TONES[t][0]}"/><bgColor rgb="FF${TONES[t][0]}"/></patternFill></fill></dxf>`,
  );
  const list = (tag: string, items: string[]) =>
    `<${tag} count="${items.length}">${items.join("")}</${tag}>`;
  return `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/><numFmt numFmtId="165" formatCode="mmm\\ yyyy"/></numFmts>${list("fonts", fonts)}${list(
    "fills",
    [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      ...fills,
    ],
  )}${list("borders", [
    "<border><left/><right/><top/><bottom/><diagonal/></border>",
    `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`,
  ])}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list("cellXfs", xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${list("dxfs", dxfs)}</styleSheet>`;
}

function sheetXml(sheet: Sheet, first: boolean) {
  const rows = sheet.rows.map((row, r) => {
    const cells = row.map((c, i) => {
      if (!c) return "";
      const at = `r="${columnName(i)}${r + 1}" s="${STYLE_NAMES.indexOf(c.style ?? "text")}"`;
      const formula = c.formula ? `<f>${escape(c.formula)}</f>` : "";
      if (typeof c.value === "number") return `<c ${at}>${formula}<v>${c.value}</v></c>`;
      if (formula) return `<c ${at} t="str">${formula}<v>${escape(c.value ?? "")}</v></c>`;
      if (!c.value) return `<c ${at}/>`;
      return `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(c.value)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  const pane = sheet.freeze
    ? `<pane ySplit="${sheet.freeze}" topLeftCell="A${sheet.freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`
    : "";
  let priority = 0;
  const tones = (sheet.tones ?? []).map(({ range, when }) => {
    const rules = Object.entries(when).map(
      ([tone, text]) =>
        `<cfRule type="cellIs" dxfId="${TONE_NAMES.indexOf(tone as Tone)}" priority="${++priority}" operator="equal"><formula>"${escape(text)}"</formula></cfRule>`,
    );
    return `<conditionalFormatting sqref="${range}">${rules.join("")}</conditionalFormatting>`;
  });
  const links = (sheet.links ?? []).map(
    (l) => `<hyperlink ref="${l.cell}" location="${escape(l.to)}" display=""/>`,
  );
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ""} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${sheet.widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("")}</cols><sheetData>${rows.join("")}</sheetData>${
    sheet.filter ? `<autoFilter ref="${sheet.filter}"/>` : ""
  }${tones.join("")}${links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}

export function writeXlsx(sheets: Sheet[], title: string): Buffer {
  const names = sheets.map((s) => s.name);
  if (
    names.some((n) => n.length > 31 || /[\\/?*[\]:']/.test(n)) ||
    new Set(names).size < names.length
  )
    throw new Error("Unusable sheet name");
  const quoted = (n: string) => escape(`'${n}'`);
  const absolute = (range: string) => range.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");
  const defined = sheets.flatMap((s, i) => [
    ...(s.filter
      ? [
          `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoted(s.name)}!${absolute(s.filter)}</definedName>`,
        ]
      : []),
    ...(s.freeze
      ? [
          `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${quoted(s.name)}!$${s.freeze}:$${s.freeze}</definedName>`,
        ]
      : []),
  ]);
  const type = (part: string, kind: string) =>
    `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const files: Record<string, string> = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type("/xl/workbook.xml", "sheet.main")}${sheets.map((_, i) => type(`/xl/worksheets/sheet${i + 1}.xml`, "worksheet")).join("")}${type("/xl/styles.xml", "styles")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escape(title)}</dc:title><dc:creator>CTaDel NEXUS</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${escape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${defined.length ? `<definedNames>${defined.join("")}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": stylesXml(),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s, i === 0)));
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([n, x]) => [n, strToU8(x)]))),
  );
}
