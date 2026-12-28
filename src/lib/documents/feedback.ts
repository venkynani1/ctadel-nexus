import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { dateRange, shortDate } from "../dates";
import { DocumentError } from "./error";
import { fileName, fill, fillDocx, repeat, templateFile } from "./template";

type Format = "docx" | "pdf";
export type FeedbackData = {
  course: string;
  startDate: string | null;
  endDate: string | null;
  trainer: string | null;
  participants: number | null;
  admin: number | null;
  material: number | null;
  delivery: number | null;
  overall: number | null;
  comments: string[];
  preparedBy: string;
  preparedOn: string;
};

/** 5 becomes "5.0" and 4.75 stays "4.75". */
export const score = (v: number | null) =>
  v === null ? "" : v.toFixed(2).replace(/(\.\d)0$/, "$1");

// Positions in points, measured from the original one-page form.
const LEFT = 38.5;
const RIGHT = 557.5;
const COLUMNS = [LEFT, 168.2, 298, 427.7, RIGHT];
const BOX = { left: 36, right: 559, top: 283.65, height: 168 };
const COMMENT = { left: 74.6, right: 557, first: 13.8, line: 13.45, size: 11 };
const PAGE = { width: 595, height: 842, bottom: 820 };
const PREPARED_TOP = 487.95;
/** The pages after the form, for comments that do not fit on it. */
const MORE = { title: "Participants’ comments, continued", top: 36, box: 52 };
const blue = rgb(0, 0.42, 0.843);
const titleBlue = rgb(0.329, 0.553, 0.831);
const black = rgb(0, 0, 0);

const wrapText = (text: string, font: PDFFont, size: number, width: number) => {
  const lines: string[] = [];
  for (const part of text.split(/\r?\n/)) {
    let line = "";
    for (let word of part.split(/\s+/).filter(Boolean)) {
      // A long web address has no spaces, so it is cut to fit.
      while (font.widthOfTextAtSize(word, size) > width) {
        if (line) lines.push(line);
        line = "";
        let n = word.length - 1;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
};

/** The same for both files, so the Word box and the PDF box always have the same height. */
async function layout(d: FeedbackData, format: Format) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // The font files are already cut down to Latin, Greek and Cyrillic. The library's own cutting
  // loses letters, so it stays off.
  const embed = async (file: string) =>
    pdf.embedFont(await templateFile(`fonts/${file}`), { subset: false });
  const sans = await embed("LiberationSans-Regular.ttf");
  const bold = await embed("LiberationSans-Bold.ttf");
  const body = await embed("Carlito-Regular.ttf"); // Same letter widths as Calibri.

  const check = (text: string, font: PDFFont) => {
    const known = new Set(font.getCharacterSet());
    return [...text].filter((c) => !/\s/.test(c) && !known.has(c.codePointAt(0)!));
  };
  // Joiners and direction marks have no shape of their own.
  const given = d.comments.map((t) => t.replace(/[\p{Cf}\uFE0F]/gu, ""));
  const unknown = new Set([
    ...[d.course, d.trainer ?? "", d.preparedBy].flatMap((t) => check(t, sans)),
    ...given.flatMap((t) => check(t, body)),
  ]);
  // Word finds another font by itself. A PDF only has the fonts inside it.
  if (unknown.size && format === "pdf")
    throw new DocumentError(
      `The PDF cannot show ${[...unknown].slice(0, 10).join(" ")}. Download Word instead, or remove these characters.`,
    );

  const cell = (text: string) => wrapText(text, sans, 7, 126.5);
  const rowHeight = (...cells: string[][]) =>
    Math.max(15.4, 6.2 + 8.05 * Math.max(...cells.map((c) => c.length)));
  const title = cell(d.course);
  const dates = cell(dateRange(d.startDate, d.endDate));
  const trainer = cell(d.trainer ?? "");
  const prepared = cell(d.preparedBy);
  const rows = { title: rowHeight(title, dates), trainer: rowHeight(trainer) };
  const preparedHeight = rowHeight(prepared);
  // How far everything below the course details moves, against the measured original.
  const shift = 104.65 + 15.4 + rows.title + rows.trainer - 158.65;

  const wrap = (c: string) => wrapText(c, body, COMMENT.size, COMMENT.right - COMMENT.left);
  const wrapped = given.map(wrap);
  const boxHeight = (parts: string[][]) =>
    Math.max(BOX.height, COMMENT.first + parts.flat().length * COMMENT.line + 10);
  const fits = (parts: string[][]) =>
    PREPARED_TOP + shift + boxHeight(parts) - BOX.height + preparedHeight <= PAGE.bottom;
  // Whole comments go on the form while there is room, and the others on pages after it.
  let onForm = 0;
  while (onForm < wrapped.length && fits(wrapped.slice(0, onForm + 1))) onForm++;
  const note = onForm || !wrapped.length ? [] : ["See the next page."];
  const comments = [...note.map(wrap), ...wrapped.slice(0, onForm)];
  const height = boxHeight(comments);
  const grown = height - BOX.height;
  return {
    pdf,
    fonts: { sans, bold, body },
    text: { title, dates, trainer, prepared, comments, more: wrapped.slice(onForm) },
    /** The same split, for Word. */
    comments: { form: [...note, ...d.comments.slice(0, onForm)], more: d.comments.slice(onForm) },
    rows,
    preparedHeight,
    shift,
    grown,
    height,
  };
}

type Layout = Awaited<ReturnType<typeof layout>>;

async function drawPdf(d: FeedbackData, l: Layout) {
  const { pdf, rows, shift, grown } = l;
  const { sans, bold, body } = l.fonts;
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  const y = (top: number) => PAGE.height - top;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({
      start: { x: x1, y: y(y1) },
      end: { x: x2, y: y(y2) },
      thickness: 0.5,
      color: black,
    });
  const box = (left: number, top: number, right: number, height: number) =>
    page.drawRectangle({
      x: left,
      y: y(top + height),
      width: right - left,
      height,
      borderWidth: 0.5,
      borderColor: black,
    });
  const text = (
    value: string,
    x: number,
    baseline: number,
    { font = sans, size = 7, color = black, align = "left" as "left" | "right" | "center" } = {},
  ) => {
    const width = font.widthOfTextAtSize(value, size);
    const left = align === "left" ? x : align === "right" ? x - width : x - width / 2;
    page.drawText(value, { x: left, y: y(baseline), size, font, color });
  };
  const label = (value: string, right: number, baseline: number) =>
    text(value, right - 1.4, baseline, { font: bold, align: "right" });
  const cell = (value: string[], x: number, baseline: number, color = black) =>
    value.forEach((v, i) => text(v, x + 2.2, baseline + i * 8.05, { color }));

  const logo = await pdf.embedJpg(await templateFile("hexaware-logo.jpeg"));
  page.drawImage(logo, { x: 43, y: y(61.95), width: 88, height: 36 });
  text("Hex 2557", 296.4, 48.5, { font: bold, align: "center" });
  text("Training Feedback Analysis", 297.7, 64.4, { font: bold, align: "center" });
  box(36, 71.85, 559, 15.95);
  text("Training Feedback Analysis", 298.5, 84.1, { font: bold, align: "center", color: blue });

  // Course details
  const t1 = 104.65;
  const t2 = t1 + 15.4;
  const t3 = t2 + rows.title;
  const t4 = t3 + rows.trainer;
  for (const top of [t1, t2, t3, t4]) line(38.25, top, 557.75, top);
  line(LEFT, t1, LEFT, t4);
  line(RIGHT, t1, RIGHT, t4);
  for (const x of COLUMNS.slice(1, 4)) line(x, t2, x, t4);
  text("Course Details", 298.25, t1 + 12.4, { font: bold, align: "center" });
  label("Course Title:", COLUMNS[1], t2 + 12.4);
  cell(l.text.title, COLUMNS[1], t2 + 12.4, titleBlue);
  label("Course Date(s):", COLUMNS[3], t2 + 12.4);
  cell(l.text.dates, COLUMNS[3], t2 + 12.4, blue);
  label("Trainer’s Name:", COLUMNS[1], t3 + 12.4);
  cell(l.text.trainer, COLUMNS[1], t3 + 12.4);
  label("No. of Participants:", COLUMNS[3], t3 + 12.4);
  cell([d.participants === null ? "" : String(d.participants)], COLUMNS[3], t3 + 12.4);

  // Scores
  const s = 178.65 + shift;
  const scoreRows: [string, number | null][] = [
    ["Training Administration:", d.admin],
    ["Training Design & Methodology:", d.material],
    ["Trainer Delivery:", d.delivery],
  ];
  for (let i = 0; i <= 4; i++) line(38.25, s + i * 15.45, 557.75, s + i * 15.45);
  for (const x of [LEFT, 211.5, 384.5, RIGHT]) line(x, s, x, s + 61.8);
  text("Maximum Score", 299.2, s + 12.4, { font: bold, align: "center" });
  text("Score", 471.2, s + 12.4, { font: bold, align: "center" });
  scoreRows.forEach(([name, value], i) => {
    const base = s + 27.8 + i * 15.45;
    label(name, 211.5, base);
    text("5.0", 299.1, base, { font: bold, align: "center" });
    text(score(value), 471.2, base, { align: "center", color: i === 0 ? blue : black });
  });
  const o = 247.65 + shift;
  box(37.9, o, 297.6, 16.4);
  box(297.6, o, 557.45, 16.4);
  label("Overall Rating:", 297.5, o + 12.2);
  text(score(d.overall), 299.8, o + 12.2, { color: blue });

  // Comments
  const c = BOX.top + shift;
  box(BOX.left, c, BOX.right, l.height);
  text(
    "Based on overall feedback received from participants, record areas of improvements if any:",
    39.75,
    c + 12.3,
    { font: bold },
  );
  /** Lines of comments from the top of a box. Each comment has a dot before its first line. */
  const write = (lines: { part: string; first: boolean }[], at: number) => {
    for (const { part, first } of lines) {
      if (first) page.drawCircle({ x: 58.9, y: y(at - 3.6), size: 1.9, color: black });
      text(part, COMMENT.left, at, { font: body, size: COMMENT.size });
      at += COMMENT.line;
    }
  };
  const inLines = (parts: string[][]) =>
    parts.flatMap((c) => c.map((part, i) => ({ part, first: i === 0 })));
  write(inLines(l.text.comments), c + COMMENT.first + 10.4);

  // Prepared by
  const p = PREPARED_TOP + shift + grown;
  line(38.25, p, 557.75, p);
  line(38.25, p + l.preparedHeight, 557.75, p + l.preparedHeight);
  for (const x of COLUMNS) line(x, p, x, p + l.preparedHeight);
  label("Prepared by:", COLUMNS[1], p + 12.4);
  cell(l.text.prepared, COLUMNS[1], p + 12.4, blue);
  label("Date:", COLUMNS[3], p + 12.4);
  cell([shortDate(d.preparedOn)], COLUMNS[3], p + 12.4, blue);

  // Comments that did not fit on the form
  const more = inLines(l.text.more);
  const perPage = Math.floor((PAGE.bottom - MORE.box - 14) / COMMENT.line);
  for (let i = 0; i < more.length; i += perPage) {
    const lines = more.slice(i, i + perPage);
    page = pdf.addPage([PAGE.width, PAGE.height]);
    text(MORE.title, 39.75, MORE.top + 8, { font: bold });
    box(BOX.left, MORE.box, BOX.right, lines.length * COMMENT.line + 14);
    write(lines, MORE.box + 14.6);
  }

  pdf.setTitle(`Training Feedback Analysis: ${d.course}`);
  pdf.setAuthor("CTaDel NEXUS");
  pdf.setCreator("CTaDel NEXUS");
  pdf.setProducer("CTaDel NEXUS");
  return pdf.save();
}

/** A page after the form with one box, which Word itself continues on as many pages as it needs. */
function addPages(xml: string, comments: string[]) {
  if (!comments.length) return xml;
  const at = xml.indexOf("{{comment}}");
  const paragraph = xml.slice(xml.lastIndexOf("<w:p ", at), xml.indexOf("</w:p>", at) + 6);
  const border = ["top", "left", "bottom", "right"]
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`)
    .join("");
  const pages = `<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:after="80"/><w:ind w:left="75"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/><w:sz w:val="14"/></w:rPr><w:t>${MORE.title}</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="10460" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="10460"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="10460" w:type="dxa"/></w:tcPr>${comments
    .map((comment) => fill(paragraph, { comment }))
    .join("")}</w:tc></w:tr></w:tbl>`;
  // The document ends with an empty paragraph, which has to stay the last one.
  const end = xml.lastIndexOf("<w:p ");
  return xml.slice(0, end) + pages + xml.slice(end);
}

const fillFeedbackDocx = (
  d: FeedbackData,
  { height, comments }: Pick<Layout, "height" | "comments">,
) =>
  fillDocx("training-feedback.docx", (xml) =>
    fill(
      repeat(
        addPages(xml, comments.more),
        "w:p",
        "comment",
        comments.form.map((comment) => ({ comment })),
      ),
      {
        course: d.course,
        dates: dateRange(d.startDate, d.endDate),
        trainer: d.trainer ?? "",
        participants: d.participants === null ? "" : String(d.participants),
        admin: score(d.admin),
        material: score(d.material),
        delivery: score(d.delivery),
        overall: score(d.overall),
        prepared_by: d.preparedBy,
        prepared_on: shortDate(d.preparedOn),
        box_pt: height.toFixed(2),
        box_emu: String(Math.round(height * 12700)),
      },
    ),
  );

export async function feedbackDocuments(d: FeedbackData, formats: Format[] = ["docx", "pdf"]) {
  const base = fileName([d.course], "FeedbackForm");
  return Promise.all(
    formats.map(async (format) => {
      const l = await layout(d, format);
      const data = await (format === "pdf" ? drawPdf(d, l) : fillFeedbackDocx(d, l));
      return { data, name: `${base}.${format}` };
    }),
  );
}
