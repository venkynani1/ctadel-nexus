import "server-only";
import { createHash } from "node:crypto";
import { readSheet } from "read-excel-file/node";
import { FileError } from "./source-file";
import { norm, squash } from "./workbook";

/** The hidden "Attendance Template" and "Trial 2" sheets only repeat the first blocks of this one. */
export const ATTENDANCE_SHEET = "Attendance Template V1";

export type AttendanceBlock = {
  title: string;
  /** The heading row in this file. */
  row: number;
  dates: string[];
  people: {
    id: string | null;
    name: string | null;
    status: string | null;
    met: boolean | null;
    marks: (string | null)[];
  }[];
  hash: string;
};

const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : null);
const text = (v: unknown) => squash(v) || null;

/** "Present" and "No Show" are the marks in use. Anything else, such as leave, stays as written. */
export function isPresent(mark: string): boolean | null {
  const m = norm(mark);
  return m === "present" ? true : m === "no show" || m === "absent" ? false : null;
}
const met = (status: string | null) =>
  norm(status) === "yes" ? true : norm(status) === "no" ? false : null;

/**
 * The sheet is a list of blocks: the training's name, then a heading row with "Emp ID", the name,
 * one date for each session and "Status", then the people. A grade beside the status is not kept.
 */
export function readBlocks(grid: unknown[][]) {
  const headings = grid.flatMap((line, i) => {
    const status = line.findIndex((c) => norm(c) === "status");
    const sessions = line.flatMap((c, col) => {
      const date = day(c);
      return date && (status < 0 || col < status) ? [{ col, date }] : [];
    });
    return sessions.length && /^(emp|hex)/.test(norm(line[1])) ? [{ i, status, sessions }] : [];
  });
  const untitled: number[] = [];
  const blocks = headings.flatMap(({ i, status, sessions }, n): AttendanceBlock[] => {
    // The name is on the heading row or on the row above it.
    const title = text(grid[i][0]) ?? text(grid[i - 1]?.[0]);
    if (!title) {
      untitled.push(i + 1);
      return [];
    }
    const people = grid.slice(i + 1, headings[n + 1]?.i ?? grid.length).flatMap((line) => {
      const [id, name] = [text(line[1]), text(line[2])];
      if (!id && !name) return [];
      const state = status < 0 ? null : text(line[status]);
      return [
        { id, name, status: state, met: met(state), marks: sessions.map((s) => text(line[s.col])) },
      ];
    });
    const dates = sessions.map((s) => s.date);
    const hash = createHash("sha256")
      .update(JSON.stringify([title, dates, people]))
      .digest("hex");
    return [{ title, row: i + 1, dates, people, hash }];
  });
  return { blocks, untitled };
}

export async function parseAttendance(data: Buffer, sheets: string[]) {
  if (!sheets.includes(ATTENDANCE_SHEET)) return { blocks: [], notes: [] };
  let grid: unknown[][];
  try {
    grid = (await readSheet(data, ATTENDANCE_SHEET)) as unknown[][];
  } catch {
    throw new FileError(`The "${ATTENDANCE_SHEET}" sheet could not be read.`);
  }
  const { blocks, untitled } = readBlocks(grid);
  const seen = new Set<string>();
  const unique = blocks.filter((b) => !seen.has(b.hash) && seen.add(b.hash));
  return {
    blocks: unique,
    notes: untitled.length
      ? [
          `Attendance lists without a training name were left out: ${ATTENDANCE_SHEET} row ${untitled.join(", ")}.`,
        ]
      : [],
  };
}
