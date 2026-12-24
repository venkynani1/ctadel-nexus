import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fill, templateFile } from "../documents/template";
import {
  COLUMN_KEYS,
  COLUMNS,
  courseGroups,
  NO_ACCOUNT,
  reconcile,
  type Column,
  type CountedRow,
  type Group,
} from "./figures";
import { basisLine, sourceLine, type ReportFacts } from "./excel";
import { chartParts } from "./chart";

/**
 * Builds the PowerPoint report from the team's own monthly deck. `training-report.pptx` holds its
 * slides with the figures cleared, and `training-report.parts.json` its cards, chips and table cells.
 * All sizes are in EMU: 914,400 to an inch, 12,700 to a point.
 */
const SLIDE = { width: 12_192_000, height: 6_858_000 };
const POINT = 12_700;
const LEFT = 502_920;
const WIDTH = 11_183_112;
/** Content ends here. Below it are the note, the footer and the page number. */
const BOTTOM = 6_172_200;
const TOP = 1_314_312;

type Box = { x: number; y: number; w: number; h: number };
type CellKind =
  "overviewHead" | "overviewRow" | "overviewTint" | "head" | "section" | "item" | "itemTint";
type Parts = Record<CellKind, [string, string]> & { shapes: Record<string, string> };
export type Logo = { data: Uint8Array; extension: "png" | "jpg"; width: number; height: number };
export type Logos = Map<string, Logo>;

/** Real widths of the deck's font. Carlito has the same measurements as Calibri. */
type Measure = (text: string, points: number, bold?: boolean) => number;
async function measurer(): Promise<Measure> {
  const font = fontkit.create(new Uint8Array(await templateFile("fonts/Carlito-Regular.ttf")));
  const cache = new Map<string, number>();
  return (text, points, bold) => {
    if (!cache.has(text)) cache.set(text, font.layout(text).advanceWidth / font.unitsPerEm);
    // Bold letters are up to 5% wider.
    return cache.get(text)! * points * POINT * (bold ? 1.05 : 1.01);
  };
}
function lineCount(measure: Measure, text: string, points: number, width: number, bold = false) {
  let lines = 1;
  let used = 0;
  const space = measure(" ", points, bold);
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = measure(word, points, bold);
    if (used && used + space + w > width) {
      lines++;
      used = 0;
    }
    used += (used ? space : 0) + w;
    // PowerPoint breaks a word that is longer than the line.
    while (used > width) {
      lines++;
      used -= width;
    }
  }
  return lines;
}

/** One slide in the making. Every box is remembered, so the finished slide can be checked. */
class Slide {
  private shapes: string[] = [];
  private nextId = 100;
  readonly images: Logo[] = [];
  readonly boxes: (Box & { name: string })[] = [];
  chart?: string;

  constructor(
    readonly layout: 1 | 2 | 3,
    readonly values: Record<string, string>,
    private readonly parts: Parts,
  ) {}

  place(part: string, box: Box, values: Record<string, string> = {}, edit = (xml: string) => xml) {
    const id = this.nextId++;
    const xml = fill(this.parts.shapes[part], values)
      .replace(/<p:cNvPr id="\d+"/, `<p:cNvPr id="${id}"`)
      .replace(
        /<a:off [^>]*\/><a:ext cx[^>]*\/>/,
        `<a:off x="${Math.round(box.x)}" y="${Math.round(box.y)}"/><a:ext cx="${Math.round(box.w)}" cy="${Math.round(box.h)}"/>`,
      );
    this.shapes.push(edit(xml));
    this.boxes.push({ ...box, name: part });
  }
  logo(logo: Logo, box: Box) {
    const scale = Math.min(box.w / logo.width, box.h / logo.height);
    const [w, h] = [logo.width * scale, logo.height * scale];
    this.images.push(logo);
    this.place(
      "Logo",
      { x: box.x, y: box.y + (box.h - h) / 2, w, h },
      {
        image: `rIdLogo${this.images.length}`,
      },
    );
    return w;
  }
  table(x: number, y: number, widths: number[], rows: TableRow[]) {
    const tr = rows.map(({ kind, height, cells, tone }) => {
      const tc = cells.map((text, i) => {
        const cell = fill(this.parts[kind][i ? 1 : 0], { text });
        // An empty cell without a text size would take 18 points and stretch its row.
        if (!text) return cell.replace(/<a:r>.*<\/a:r>/, '<a:endParaRPr lang="en-US" sz="1000"/>');
        if (!i) return cell;
        const narrow = cell
          .replace("<a:tcPr ", '<a:tcPr marL="27432" ')
          .replace('marR="73152"', 'marR="27432"');
        return kind.startsWith("item")
          ? narrow.replace("1E8A5B", tone ?? "1E8A5B")
          : kind.startsWith("overview")
            ? cell
            : narrow;
      });
      return `<a:tr h="${Math.round(height)}">${tc.join("")}</a:tr>`;
    });
    const grid = widths.map((w) => `<a:gridCol w="${Math.round(w)}"/>`).join("");
    const box = { x, y, w: sum(widths), h: sum(rows.map((r) => r.height)) };
    this.place("Table", box, { table: "" }, (xml) =>
      xml.replace("</a:tblPr>", `</a:tblPr><a:tblGrid>${grid}</a:tblGrid>${tr.join("")}`),
    );
  }
  frame(relationship: string, box: Box) {
    const id = this.nextId++;
    this.shapes.push(
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Chart" descr="Trainings in each month by status. The table below holds the same figures."/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.w}" cy="${box.h}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${relationship}"/></a:graphicData></a:graphic></p:graphicFrame>`,
    );
    this.boxes.push({ ...box, name: "Chart" });
  }
  xml(base: string, page: number) {
    return fill(base, { ...this.values, page: String(page) }).replace(
      "</p:spTree>",
      () => `${this.shapes.join("")}</p:spTree>`,
    );
  }
}
type TableRow = { kind: CellKind; height: number; cells: string[]; tone?: string };
const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );

const combined = (t: Group | { ongoing: number; scheduled: number }) => t.ongoing + t.scheduled;
const some = (n: number) => (n ? String(n) : "");

export async function reportDeck(
  facts: ReportFacts,
  logos: Logos,
  remark: string,
): Promise<Buffer> {
  const { report } = facts;
  const problems = reconcile(report);
  if (problems.length) throw new Error(`Totals do not agree: ${problems.join(" ")}`);
  const parts = JSON.parse((await templateFile("training-report.parts.json")).toString()) as Parts;
  const measure = await measurer();
  const { period } = report;
  const annual = period.type === "annual";
  const slides: Slide[] = [
    new Slide(
      1,
      { report: `${annual ? "Annual" : "Monthly"} Training Report`, period: period.label },
      parts,
    ),
    ...overview(facts, parts, measure, remark),
  ];
  const content = (eyebrow: string, title: string, note: string) =>
    new Slide(3, { eyebrow, title: `${title} — ${period.short}`, note }, parts);
  if (annual) {
    slides.push(comparison(facts, content));
    slides.push(...accountTable(facts, content, measure));
    slides.push(...participants(facts, content));
  } else {
    slides.push(...accountCards(report.counted, content, measure, logos));
    slides.push(...programmes(report.counted, content, measure));
  }
  const files = await assemble(slides, facts);
  verify(slides, files, facts);
  return Buffer.from(zipSync(files));
}
type Content = (eyebrow: string, title: string, note: string) => Slide;

function overview(facts: ReportFacts, parts: Parts, measure: Measure, remark: string): Slide[] {
  const { report } = facts;
  const { totals, period } = report;
  const carried = report.counted.filter((r) => r.carriedOver).length;
  const split = combined(totals)
    ? ` On Going ${totals.ongoing}, Scheduled ${totals.scheduled}.`
    : "";
  const note = `${basisLine(report)}.${carried ? ` ${carried} began earlier.` : ""}${split} ${sourceLine(facts)}.`;
  const widths = [1_881_561, 2_060_859, 1_665_625, 3_133_634, 1_431_340, 1_130_335];
  const remarkHeight = remark
    ? 60_000 + 182_880 * lineCount(measure, remark, 12, WIDTH - 182_880, true)
    : 0;
  const y = 2_670_048;
  const groups = report.categories.length ? report.categories : [];
  return (groups.length ? chunks(groups, 9) : [[]]).map((page, n, pages) => {
    const slide = new Slide(
      2,
      {
        eyebrow: "PROGRAM OVERVIEW",
        title: `Overall Trainings — ${period.short}${n ? " (continued)" : ""}`,
        note,
        total: String(totals.total),
        completed: some(totals.completed) || "-",
        ongoing: some(combined(totals)) || "-",
        wip: some(totals.wip) || "-",
        cancelled: some(totals.cancelled) || "-",
      },
      parts,
    );
    const height = Math.min(638_249, (BOTTOM - remarkHeight - y) / (page.length + 1));
    slide.table(547_270, y, widths, [
      {
        kind: "overviewHead",
        height,
        cells: [
          "Category",
          "Total Requirements",
          "Completed",
          "On Going / Scheduled",
          "WIP",
          "Cancelled",
        ],
      },
      ...page.map((g, i): TableRow => ({
        kind: i % 2 ? "overviewTint" : "overviewRow",
        height,
        cells: [g.name, ...[g.total, g.completed, combined(g), g.wip, g.cancelled].map(some)],
      })),
    ]);
    if (remark && n === pages.length - 1)
      slide.place(
        "Remark",
        { x: LEFT, y: BOTTOM - remarkHeight + 30_000, w: WIDTH, h: remarkHeight - 30_000 },
        { text: remark },
      );
    return slide;
  });
}

const CARD = { w: 3_605_784, h: 1_554_480, stepX: 3_788_664, stepY: 1_624_000 };
const COURSE = { width: 2_188_464, line: 182_880, pad: 76_200 };

/** One card for each account. An account with many trainings goes on in a second card. */
function accountCards(
  rows: CountedRow[],
  content: Content,
  measure: Measure,
  logos: Logos,
): Slide[] {
  const mine = rows.filter((r) => r.category?.toLowerCase() === "ctadel");
  const names = [...new Set(mine.map((r) => r.account ?? NO_ACCOUNT))].sort((a, b) =>
    a.localeCompare(b),
  );
  type Course = { label: string; column: Column; height: number };
  const room = CARD.h - 569_352 - 100_000;
  const cards: { name: string; courses: Course[] }[] = [];
  for (const name of names) {
    let courses: Course[] = [];
    let used = 0;
    let more = false;
    const close = () => {
      cards.push({ name: more ? `${name} (continued)` : name, courses });
      more = true;
      courses = [];
      used = 0;
    };
    for (const g of courseGroups(mine.filter((r) => (r.account ?? NO_ACCOUNT) === name))) {
      const lines = lineCount(measure, g.label, 12, COURSE.width - 182_880);
      const height = lines * COURSE.line + COURSE.pad;
      if (used + height > room) {
        if (!courses.length)
          throw new DeckError(`The training name "${g.label}" is too long for a slide.`);
        close();
      }
      courses.push({ label: g.label, column: g.column, height });
      used += height;
    }
    close();
  }
  const note =
    "A training that was completed after the period ended is On Going here, because it was still running.";
  if (!cards.length)
    return [
      emptySlide(
        content("CTADEL", "CTaDel Training", ""),
        "No CTaDel training ran in this period.",
      ),
    ];
  return chunks(cards, 9).map((page, n) => {
    const slide = content(
      "CTADEL",
      `CTaDel Training${n ? " (continued)" : ""}`,
      mine.some((r) => r.ranOn) ? note : "",
    );
    page.forEach((card, i) => {
      const x = LEFT + (i % 3) * CARD.stepX;
      const y = TOP + Math.floor(i / 3) * CARD.stepY;
      slide.place("Card", { x, y, w: CARD.w, h: CARD.h });
      const logo = logos.get(card.name.replace(" (continued)", "").toLowerCase());
      const logoWidth = logo
        ? slide.logo(logo, { x: x + 141_259, y: y + 110_000, w: 960_000, h: 360_000 })
        : 0;
      const nameX = x + (logo ? 141_259 + Math.max(logoWidth, 700_000) + 60_000 : 73_152);
      const nameWidth = x + CARD.w - nameX - 60_000;
      const inner = nameWidth - 182_880;
      const size = [16, 14, 12, 11].find((s) => measure(card.name, s, true) <= inner) ?? 11;
      if (lineCount(measure, card.name, size, inner, true) > 2)
        throw new DeckError(`The account name "${card.name}" is too long for a slide.`);
      slide.place(
        "Account",
        { x: nameX, y: y + 87_492, w: nameWidth, h: 420_000 },
        { text: card.name },
        (xml) => xml.replace(/sz="1600"/g, `sz="${size * 100}"`),
      );
      slide.place("Rule", { x: x + 164_592, y: y + 569_352, w: 3_276_600, h: 0 });
      let at = y + 569_352 + 50_000 + (room - sum(card.courses.map((c) => c.height))) / 2;
      for (const course of card.courses) {
        const middle = at + course.height / 2;
        slide.place("Dot", { x: x + 180_109, y: middle - 64_008, w: 128_016, h: 128_016 });
        slide.place(
          "Course",
          { x: x + 361_480, y: at, w: COURSE.width, h: course.height },
          { text: course.label },
        );
        slide.place(
          course.column,
          { x: x + 2_640_000, y: middle - 118_872, w: 822_960, h: 237_744 },
          { text: COLUMNS[course.column] },
        );
        at += course.height;
      }
    });
    return slide;
  });
}

/** The Demand Based sheet's own words, as headed in the team's deck. */
const SECTIONS: Record<string, string> = {
  tech: "TECHNOLOGY PROGRAMMES",
  support: "SUPPORT PROGRAMS",
};
const TONES: Record<Column, string> = {
  completed: "1E8A5B",
  ongoing: "1C6FD6",
  scheduled: "1C6FD6",
  wip: "8A6508",
  cancelled: "C0392B",
};

/** Two columns of tables, as in the deck. Each column runs on to the next slide when it is full. */
function programmes(rows: CountedRow[], content: Content, measure: Measure): Slide[] {
  const listed = rows.filter(
    (r) => r.category?.toLowerCase() !== "ctadel" && r.column !== "cancelled",
  );
  const cancelled = rows.filter(
    (r) => r.category?.toLowerCase() !== "ctadel" && r.column === "cancelled",
  ).length;
  const demand = listed.filter((r) => r.category === "Demand Based");
  const others = listed.filter((r) => r.category !== "Demand Based");
  const y = 1_480_242;
  const sections = (list: CountedRow[], name: (r: CountedRow) => string) => {
    const groups = new Map<string, CountedRow[]>();
    for (const r of list) groups.set(name(r), [...(groups.get(name(r)) ?? []), r]);
    return [...groups];
  };
  const flow = (title: string, groups: [string, CountedRow[]][], width: number): TableRow[][] => {
    const pages: TableRow[][] = [];
    let page: TableRow[] = [];
    let used = 0;
    const start = (more: boolean) => {
      page = [
        { kind: "head", height: 384_048, cells: [more ? `${title} (continued)` : title, "✓"] },
      ];
      used = 384_048;
      pages.push(page);
    };
    if (groups.length) start(false);
    for (const [name, list] of groups) {
      const done = list.filter((r) => r.column === "completed").length;
      const head = (more: boolean): TableRow => ({
        kind: "section",
        height: 292_608,
        cells: more ? [`${name} (continued)`, ""] : [name, String(done)],
      });
      const items = courseGroups(list)
        .sort((a, b) => COLUMN_KEYS.indexOf(a.column) - COLUMN_KEYS.indexOf(b.column))
        .map((g): TableRow => {
          const lines = lineCount(measure, g.label, 11, width - 180_000);
          return {
            kind: "item",
            height: Math.max(251_728, lines * 167_640 + 20_000),
            cells: [g.label, g.column === "completed" ? "✓" : COLUMNS[g.column]],
            tone: TONES[g.column],
          };
        });
      items.forEach((item, i) => {
        const needs = item.height + (i ? 0 : 292_608);
        if (used + needs > BOTTOM - y) {
          start(true);
          if (i) {
            page.push(head(true));
            used += 292_608;
          }
        }
        if (!i) {
          page.push(head(false));
          used += 292_608;
        }
        const tint = page.length % 2 === 1;
        page.push({ ...item, kind: tint ? "itemTint" : "item" });
        used += item.height;
      });
    }
    return pages;
  };
  const left = flow(
    "Demand Based Training",
    sections(demand, (r) =>
      r.subCategory
        ? (SECTIONS[r.subCategory.toLowerCase()] ?? r.subCategory.toUpperCase())
        : "OTHER DEMAND BASED",
    ).sort((a, b) => Number(a[0].startsWith("OTHER")) - Number(b[0].startsWith("OTHER"))),
    4_700_000,
  );
  const right = flow(
    others.some((r) => r.category === "Mavericks")
      ? "Mavericks and Other Programs"
      : "Other Programs",
    sections(others, (r) => (r.category ?? "No category").toUpperCase()).sort(
      (a, b) => rank(a[0]) - rank(b[0]),
    ),
    4_700_000,
  );
  const note = `✓ and the section numbers count completed trainings.${
    cancelled
      ? ` ${cancelled} cancelled ${cancelled === 1 ? "training is" : "trainings are"} not listed.`
      : ""
  }`;
  const total = Math.max(left.length, right.length);
  if (!total)
    return [
      emptySlide(
        content("EXTERNAL PROGRAMS", "External Trainings", ""),
        "No external training ran in this period.",
      ),
    ];
  return Array.from({ length: total }, (_, n) => {
    const slide = content(
      "EXTERNAL PROGRAMS",
      `External Trainings${n ? " (continued)" : ""}`,
      note,
    );
    if (left[n]) slide.table(542_696, y, [4_700_000, 700_000], left[n]);
    if (right[n]) slide.table(6_094_476, y, [4_700_000, 700_000], right[n]);
    return slide;
  });
}
const RANK = ["MAVERICKS", "OD", "COMPETENCY", "MASTERCLASS"];
const rank = (name: string) => (RANK.indexOf(name) + RANK.length + 1) % (RANK.length + 1);

function emptySlide(slide: Slide, text: string) {
  slide.place("Course", { x: LEFT, y: 1_800_000, w: 9_000_000, h: 365_760 }, { text }, (xml) =>
    xml.replace(/sz="1200"/g, 'sz="1600"'),
  );
  return slide;
}

function comparison({ months = [] }: ReportFacts, content: Content): Slide {
  const slide = content(
    "MONTHLY COMPARISON",
    "Trainings Each Month",
    "Each month as in its own report. A training that ran in two months is in both, so the months do not add up to the year.",
  );
  slide.frame("rIdChart", { x: LEFT, y: 1_260_000, w: WIDTH, h: 2_860_000 });
  slide.chart = "rIdChart";
  const row = (name: string, value: (m: Group) => number, i: number): TableRow => ({
    kind: i % 2 ? "itemTint" : "item",
    height: 270_000,
    cells: [name, ...months.map((m) => some(value(m)))],
    tone: "333333",
  });
  slide.table(
    LEFT,
    4_200_000,
    [1_583_112, ...months.map(() => 800_000)],
    [
      { kind: "head", height: 320_000, cells: ["Status", ...months.map((m) => m.name)] },
      ...COLUMN_KEYS.map((k, i) => row(COLUMNS[k], (m) => m[k], i)),
      { ...row("Total", (m) => m.total, 0), kind: "section" },
    ],
  );
  return slide;
}

/** The accounts with the most trainings. The Excel report has them all. */
function accountTable({ report }: ReportFacts, content: Content, measure: Measure): Slide[] {
  const heads = ["Account", "Total", "Completed", "Open", "Cancelled"];
  const widths = [2_326_847, 600_000, 980_000, 600_000, 890_000];
  const rowHeight = 262_000;
  const perColumn = Math.floor((BOTTOM - 1_480_242 - 340_000) / rowHeight);
  const named = report.accounts.filter((g) => g.name !== NO_ACCOUNT);
  const unnamed = report.accounts.find((g) => g.name === NO_ACCOUNT)?.total ?? 0;
  const shown = named.slice(0, perColumn * 2);
  const rest = named.slice(perColumn * 2);
  const cut = (name: string) => {
    if (measure(name, 11) <= widths[0] - 180_000) return name;
    let n = name.length;
    while (measure(`${name.slice(0, n)}…`, 11) > widths[0] - 180_000) n--;
    return `${name.slice(0, n).trimEnd()}…`;
  };
  const slide = content(
    "ACCOUNTS",
    "Trainings by Account",
    `Open is On Going, Scheduled and WIP.${rest.length ? ` ${rest.length} more accounts with ${sum(rest.map((g) => g.total))} trainings are in the Excel report.` : ""}${unnamed ? ` ${unnamed} trainings have no account in the workbook.` : ""}`,
  );
  chunks(shown, perColumn).forEach((part, i) =>
    slide.table([542_696, 6_294_476][i], 1_480_242, widths, [
      { kind: "head", height: 340_000, cells: heads },
      ...part.map((g, r): TableRow => ({
        kind: r % 2 ? "itemTint" : "item",
        height: rowHeight,
        cells: [cut(g.name), ...[g.total, g.completed, combined(g) + g.wip, g.cancelled].map(some)],
        tone: "333333",
      })),
    ]),
  );
  return [slide];
}

function participants({ participation: list = [] }: ReportFacts, content: Content): Slide[] {
  const year = list.find((p) => p.name === "Year");
  if (!year) return [];
  const slide = content(
    "PARTICIPANTS AND FEEDBACK",
    "Attendance and Scores",
    "Source: CTaDel Metrics workbook, by the month a training ended. It lists other trainings than the slides before. Scores are out of 5.",
  );
  const number = (n: number | null) => (n === null ? "" : n.toLocaleString("en-IN"));
  const mark = (n: number | null) => (n === null ? "" : n.toFixed(2));
  const months = list.filter((p) => p !== year);
  slide.table(
    LEFT,
    1_480_242,
    [1_683_112, ...Array.from({ length: 8 }, () => 1_187_500)],
    [
      {
        kind: "head",
        height: 340_000,
        cells: [
          "Month",
          "Trainings",
          "Nominated",
          "Attended",
          "Attendance",
          "Admin",
          "Design",
          "Trainer",
          "Overall",
        ],
      },
      ...[...months, year].map((p, i): TableRow => ({
        kind: p === year ? "section" : i % 2 ? "itemTint" : "item",
        height: 300_000,
        cells: [
          p.name,
          number(p.trainings),
          number(p.nominated),
          number(p.attended),
          p.bothNominated ? `${Math.round(((p.bothAttended ?? 0) / p.bothNominated) * 100)}%` : "",
          ...[p.admin, p.material, p.trainer, p.overall].map(mark),
        ],
        tone: "333333",
      })),
    ],
  );
  return [slide];
}

/** Something in the data that cannot fit, worded for the person making the report. */
export class DeckError extends Error {}

async function assemble(slides: Slide[], facts: ReportFacts) {
  const files = unzipSync(new Uint8Array(await templateFile("training-report.pptx")));
  const text = (name: string) => strFromU8(files[name]);
  const bases = [1, 2, 3].map((n) => text(`ppt/slides/slide${n}.xml`));
  const rels = text("ppt/slides/_rels/slide1.xml.rels");
  const relation = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const media = new Map<Logo, string>();
  slides.forEach((slide, i) => {
    const n = i + 1;
    files[`ppt/slides/slide${n}.xml`] = strToU8(slide.xml(bases[slide.layout - 1], n));
    const extra = slide.images.map((logo, k) => {
      if (!media.has(logo)) {
        media.set(logo, `logo${media.size + 1}.${logo.extension}`);
        files[`ppt/media/${media.get(logo)}`] = new Uint8Array(logo.data);
      }
      return relation(`rIdLogo${k + 1}`, "image", `../media/${media.get(logo)}`);
    });
    if (slide.chart) {
      extra.push(relation(slide.chart, "chart", "../charts/chart1.xml"));
      Object.assign(files, chartParts(facts.months ?? []));
    }
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(
      rels.replace("</Relationships>", `${extra.join("")}</Relationships>`),
    );
  });
  // The first three slides are in the package already. Further ones are added to its lists.
  const added = slides.map((_, i) => i + 1).filter((n) => n > 3);
  const types = text("[Content_Types].xml")
    .replace(
      "<Override",
      `<Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/><Override`,
    )
    .replace(
      "</Types>",
      `${added.map((n) => `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}${
        slides.some((s) => s.chart)
          ? '<Override PartName="/ppt/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>'
          : ""
      }</Types>`,
    );
  files["[Content_Types].xml"] = strToU8(types);
  files["ppt/_rels/presentation.xml.rels"] = strToU8(
    text("ppt/_rels/presentation.xml.rels").replace(
      "</Relationships>",
      `${added.map((n) => relation(`rIdSlide${n}`, "slide", `slides/slide${n}.xml`)).join("")}</Relationships>`,
    ),
  );
  files["ppt/presentation.xml"] = strToU8(
    text("ppt/presentation.xml").replace(
      "</p:sldIdLst>",
      `${added.map((n) => `<p:sldId id="${300 + n}" r:id="rIdSlide${n}"/>`).join("")}</p:sldIdLst>`,
    ),
  );
  files["docProps/core.xml"] = strToU8(
    fill(text("docProps/core.xml"), {
      name: `CTaDel & External Trainings, ${facts.report.period.label}`,
      now: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    }),
  );
  return files;
}

/** Checks every finished slide. A deck that fails is never saved, so it cannot be downloaded. */
export function verify(
  slides: Slide[],
  files: Record<string, Uint8Array>,
  { report }: ReportFacts,
) {
  const fail = (n: number, why: string): never => {
    throw new Error(`Slide ${n} failed its check: ${why}`);
  };
  slides.forEach((slide, i) => {
    const n = i + 1;
    const xml = strFromU8(files[`ppt/slides/slide${n}.xml`]);
    if (/\{\{|undefined|NaN/.test(xml.replace(/<a:t>[^<]*<\/a:t>/g, "")))
      fail(n, "an empty marker");
    const open: string[] = [];
    for (const [, close, tag, self] of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g))
      if (close) {
        if (open.pop() !== tag) fail(n, `broken structure at ${tag}`);
      } else if (!self) open.push(tag);
    if (open.length) fail(n, "broken structure");
    const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    if (new Set(ids).size < ids.length) fail(n, "two shapes with one id");
    const rels = strFromU8(files[`ppt/slides/_rels/slide${n}.xml.rels`]);
    for (const [, id] of xml.matchAll(/r:(?:embed|id)="([^"]+)"/g))
      if (!rels.includes(`Id="${id}"`)) fail(n, `a missing part ${id}`);
    for (const [, target] of rels.matchAll(/Target="\.\.\/([^"]+)"/g))
      if (!files[`ppt/${target}`]) fail(n, `a missing file ${target}`);
    if (!xml.includes("Hexavarsity logo") || !xml.includes("Hexaware  ·  Hexavarsity"))
      fail(n, "no logo or footer");
    for (const b of slide.boxes)
      if (b.x < 0 || b.y < 0 || b.x + b.w > SLIDE.width || b.y + b.h > 6_217_920)
        fail(n, `${b.name} leaves its area`);
    const blocks = slide.boxes.filter((b) => ["Card", "Table", "Chart", "Remark"].includes(b.name));
    blocks.forEach((a, k) =>
      blocks.slice(k + 1).forEach((b) => {
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
          fail(n, `${a.name} and ${b.name} overlap`);
      }),
    );
  });
  // The headline numbers are read back from the file and compared with the records.
  const shown = [
    ...strFromU8(files["ppt/slides/slide2.xml"]).matchAll(
      /name="Card (\w+)".*?<a:t>([^<]*)<\/a:t>/g,
    ),
  ].map((m) => [m[1], m[2] === "-" ? 0 : Number(m[2])]);
  const count = (...keys: Column[]) => report.counted.filter((r) => keys.includes(r.column)).length;
  const expected = {
    total: report.counted.length,
    completed: count("completed"),
    ongoing: count("ongoing", "scheduled"),
    wip: count("wip"),
    cancelled: count("cancelled"),
  };
  if (JSON.stringify(Object.fromEntries(shown)) !== JSON.stringify(expected))
    fail(2, "the headline differs from the records");
}

/** Width and height from the file itself. */
export function readLogo(data: Uint8Array): Logo | null {
  const b = Buffer.from(data);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return { data, extension: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8)
    for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2))
      if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1]))
        return {
          data,
          extension: "jpg",
          height: b.readUInt16BE(i + 5),
          width: b.readUInt16BE(i + 7),
        };
  return null;
}
