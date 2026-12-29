import { unzipSync } from "fflate";
import { auditFilters, AUDIT_ROWS, type AuditEntry } from "@/lib/audit";
import { today } from "@/lib/dates";
import type { FeedbackFields, ImportedComment } from "@/lib/feedback";
import { base64, fromBase64 } from "@/lib/file-type";
import { logoProblem, MAX_LOGO, type LogoFile } from "@/lib/logo-files";
import { readPeriod, type ReportRow } from "@/lib/reports/figures";
import type { Format } from "@/lib/reports/make";
import { readParticipation } from "@/lib/reports/source";
import type { RequirementValues } from "@/lib/requirement";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import type { ParsedWorkbook } from "@/lib/workbook";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook-names";
import { get, getBytes, post, refresh, safely, settle, type Answer } from "./api";
import { inBackground } from "./background";
import { loadReportData } from "./report-data";

export type MadeFile = { name: string; data: Uint8Array };

export function save({ name, data }: MadeFile) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The server allows and logs every file before it is handed over. */
async function made(area: string, file: MadeFile): Promise<MadeFile> {
  await post("do/file-made", new URLSearchParams({ area, name: file.name }));
  return file;
}
type Form = Record<string, unknown>;

export async function makeReport(form: Form) {
  const period = readPeriod(form, today());
  const format = form.format as Format;
  const { rows, source } = await loadReportData();
  const participation =
    period.type === "annual"
      ? readParticipation(
          (
            await get<{ rows: Parameters<typeof readParticipation>[0] }>("participation", {
              year: period.year,
            })
          ).rows,
          period.year,
        )
      : undefined;
  const logos =
    format === "powerpoint" && period.type === "monthly" ? await loadLogos(rows, period.from) : [];
  return made(
    "training_reports",
    await inBackground(
      "makeReport",
      { rows, source },
      period,
      format,
      today(),
      participation,
      logos,
    ),
  );
}
/** The logos of the accounts that began a training in this month. */
async function loadLogos(rows: ReportRow[], from: string) {
  const month = from.slice(0, 7);
  const wanted = new Set(
    rows.flatMap((r) => (r.account && r.start?.startsWith(month) ? [r.account.toLowerCase()] : [])),
  );
  if (!wanted.size) return [];
  const { logos } = await get<{ logos: { id: string; name: string }[] }>("report-logos");
  return Promise.all(
    logos
      .filter((l) => wanted.has(l.name.toLowerCase()))
      .map(async (l) => ({ name: l.name, data: await getBytes("logo", { id: l.id }) })),
  );
}

export async function makeFeedback(form: Form) {
  const { training, imported } = form.training
    ? await get<{ training: FeedbackFields | null; imported: ImportedComment[] }>(
        "page/feedback-one",
        { id: String(form.training) },
      )
    : { training: null, imported: [] };
  const comments = imported.flatMap((c) => (c.in_report ? [c.body] : []));
  return made("training_feedback", await inBackground("makeFeedback", form, training, comments));
}

/** Reads the automation's report in this browser. The file itself is not sent anywhere. */
export async function readReportComments(file: File) {
  if (file.size > MAX_FILE_BYTES) throw new Error(FILE_TOO_LARGE);
  return inBackground("readCommentReport", await contents(file));
}
export const makeEvaluation = async (form: Form) =>
  made("trainer_evaluation", await inBackground("makeEvaluation", form));

/** Small enough for one request each. A piece that fails is sent again; the server keeps one copy. */
const PIECE = 450_000;
const ROWS = 150;
async function send(upload: string, kind: string, pieces: string[]) {
  for (const [part, data] of pieces.entries())
    for (let attempt = 1; ; attempt++)
      try {
        await post("upload", data, { id: upload, kind, part });
        break;
      } catch (error) {
        const status = (error as { status?: number }).status ?? 0;
        if (attempt === 3 || (status > 0 && status < 500)) throw error;
        await new Promise((r) => setTimeout(r, attempt * 700));
      }
}
/** Lists as JSON text, cut where a piece would get too large. */
function inPieces(items: unknown[], most: number) {
  const pieces: string[] = [];
  let open: string[] = [];
  let size = 0;
  for (const item of items) {
    const text = JSON.stringify(item);
    if (open.length && (open.length === most || size + text.length > PIECE)) {
      pieces.push(`[${open.join(",")}]`);
      open = [];
      size = 0;
    }
    open.push(text);
    size += text.length;
  }
  if (open.length) pieces.push(`[${open.join(",")}]`);
  return pieces;
}

async function openPreview(
  kind: WorkbookKind,
  name: string,
  data: Uint8Array,
  from?: string,
): Promise<FormState> {
  const parsed: ParsedWorkbook = await inBackground("readWorkbook", data);
  if (parsed.kind !== kind)
    return {
      error: `This is the ${WORKBOOK_NAMES[parsed.kind]} workbook, not ${WORKBOOK_NAMES[kind]}. Choose it in the ${WORKBOOK_NAMES[parsed.kind]} box.`,
    };
  const upload = crypto.randomUUID();
  const file: string[] = [];
  // Three bytes make four letters, so each piece must hold a multiple of three.
  if (!from)
    for (let i = 0; i < data.length; i += PIECE) file.push(base64(data.subarray(i, i + PIECE)));
  const rows = inPieces(
    parsed.rows.map(({ sheet, row, cells, identity, account, category, batch, cost }) => ({
      sheet,
      row,
      cells,
      identity,
      account,
      category,
      batch,
      cost,
    })),
    ROWS,
  );
  const attendance = inPieces(
    (parsed.attendance ?? []).map(({ title, row, dates, people }) => ({
      title,
      row,
      dates,
      people,
    })),
    1000,
  );
  await send(upload, "file", file);
  await send(upload, "rows", rows);
  await send(upload, "attendance", attendance);
  return settle(
    await post<Answer>(
      "do/open-import",
      new URLSearchParams({
        upload,
        kind,
        name,
        ...(from && { from }),
        parts: JSON.stringify({
          file: file.length,
          rows: rows.length,
          attendance: attendance.length,
        }),
        about: JSON.stringify({
          untitled: parsed.untitled,
          extraColumns: parsed.extraColumns,
          sheets: parsed.sheets,
          notes: parsed.notes,
        }),
      }),
    ),
  );
}
const contents = async (file: File) => new Uint8Array(await file.arrayBuffer());

export const uploadWorkbook = (kind: WorkbookKind) => (_: FormState, data: FormData) =>
  safely(async () => {
    const file = data.get("file") as File;
    if (!file?.size) return { error: "Choose the Excel file first." };
    return openPreview(kind, file.name, await contents(file));
  });

type Stored = { file: { name: string; parts: number; data: string } };
async function loadWorkbook(id: string, reuse: boolean): Promise<MadeFile> {
  const extra = reuse ? { reuse: 1 } : {};
  const { file } = await get<Stored>("workbook", { id, ...extra });
  const pieces = [fromBase64(file.data)];
  for (let part = 1; part < file.parts; part++)
    pieces.push(fromBase64((await get<Stored>("workbook", { id, part, reuse: 1 })).file.data));
  return { name: file.name, data: await contents(new File(pieces, file.name)) };
}
export const downloadWorkbook = async (id: string) => save(await loadWorkbook(id, false));
/** Restoring goes through the same preview, so nothing changes until it is confirmed. */
export const restoreVersion = (id: string, kind: WorkbookKind) => () =>
  safely(async () => {
    const { name, data } = await loadWorkbook(id, true);
    return openPreview(kind, name, data, id);
  });

const sendLogo = (id: string, bytes: Uint8Array) => post<Answer>("logo", base64(bytes), { id });
export const saveLogo = (id: string) => (_: FormState, data: FormData) =>
  safely(async () => {
    const file = data.get("file") as File;
    if (!file?.size) return { error: "Choose a picture first." };
    if (file.size > MAX_LOGO) return { error: "Use a picture under 1 MB." };
    const bytes = await contents(file);
    const error = logoProblem(bytes);
    return error ? { error } : settle(await sendLogo(id, bytes));
  });

const MOST_LOGOS = 200;
/** The pictures themselves, also those inside a zip file. */
export async function readLogoFiles(files: File[]): Promise<LogoFile[]> {
  if (files.some((f) => f.size > MAX_FILE_BYTES)) throw new Error(FILE_TOO_LARGE);
  const found: LogoFile[] = [];
  for (const file of files) {
    const bytes = await contents(file);
    if (!/\.zip$/i.test(file.name)) {
      found.push({ name: file.name, data: bytes });
      continue;
    }
    let inside = 0;
    const pictures = unzipSync(bytes, {
      filter: (f) =>
        /\.(png|jpe?g)$/i.test(f.name) &&
        !/(^|\/)(\.|__MACOSX)/.test(f.name) &&
        f.originalSize <= MAX_LOGO &&
        ++inside <= MOST_LOGOS,
    });
    for (const [name, data] of Object.entries(pictures))
      found.push({ name: name.split("/").at(-1)!, data });
  }
  if (found.length > MOST_LOGOS) throw new Error(`Choose up to ${MOST_LOGOS} pictures at a time.`);
  return found;
}
/** One request each, so a fault half way keeps the logos that were saved before it. */
export async function saveLogos(
  logos: { id: string; data: Uint8Array }[],
  saved: (id: string) => void,
): Promise<FormState> {
  const result = await safely(async () => {
    for (const { id, data } of logos) {
      const { error } = await sendLogo(id, data);
      if (error) return { error };
      saved(id);
    }
  });
  refresh();
  return result;
}

export async function exportAudit(search: Record<string, string>) {
  const rows: AuditEntry[] = [];
  const filters = auditFilters(search);
  for (;;) {
    const page = (
      await get<{ rows: AuditEntry[] }>("audit-export", { ...filters, before: rows.at(-1)?.id })
    ).rows;
    rows.push(...page);
    if (page.length < 2000 || rows.length >= AUDIT_ROWS) break;
  }
  save(await inBackground("auditWorkbook", rows.slice(0, AUDIT_ROWS)));
}

export type IntakeState =
  | { error: string; sourceText?: string }
  | { values: RequirementValues; sourceText: string; notes: string[] }
  | undefined;

/** A large photo or screenshot is made smaller first. Providers do that themselves anyway. */
async function smaller(image: { mediaType: string; data: string }) {
  if (image.data.length < 700_000) return image;
  const bitmap = await createImageBitmap(
    new Blob([fromBase64(image.data)], { type: image.mediaType }),
  );
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(bitmap.width * scale, bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return { mediaType: "image/jpeg", data: base64(new Uint8Array(await blob.arrayBuffer())) };
}

/** Reads pasted text or a file here, and lets the AI suggest the fields. Nothing is saved yet. */
export async function readRequirement(_: IntakeState, data: FormData): Promise<IntakeState> {
  let sourceText = "";
  let state: IntakeState;
  const result = await safely(async () => {
    const file = data.get("file");
    let file64: { type: string; data: string } | undefined;
    let notes: string[] = [];
    if (file instanceof File && file.size) {
      const source = await inBackground("readSource", await contents(file), file.name);
      ({ text: sourceText, notes } = source);
      const { image, pdf } = source.input;
      if (pdf) file64 = { type: "application/pdf", data: pdf };
      if (image) {
        const { mediaType, data } = await smaller(image);
        file64 = { type: mediaType, data };
      }
    } else {
      const text = String(data.get("text") ?? "").trim();
      if (!text) return { error: "Paste the requirement or choose a file first." };
      if (text.length > 60_000)
        return { error: "This text is too long. Paste only the part with the requirement." };
      sourceText = text;
    }
    const answer = file64
      ? await post<Answer>("do/read-requirement", file64.data, { type: file64.type })
      : await post<Answer>("do/read-requirement", new URLSearchParams({ text: sourceText }));
    if (answer.error) return { error: answer.error };
    state = { values: answer.values as RequirementValues, sourceText, notes };
  });
  return state ?? { error: result?.error ?? "This did not work. Try again.", sourceText };
}
