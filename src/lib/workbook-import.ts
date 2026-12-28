import { parseMetricsWorkbook } from "./metrics-workbook";
import { looksLikeRequirements, parseRequirementWorkbook } from "./requirement-workbook";
import type { ParsedWorkbook } from "./workbook";

/** What the preview of an import says. The database makes it: see open_import(). */
export type ImportSummary = {
  new: number;
  modified: number;
  unchanged: number;
  possible_deletion: number;
  ambiguous: number;
  /** The version this preview was compared with. */
  base: string | null;
  /** Changes if the comparison would come out differently. */
  fingerprint: string;
  untitled: ParsedWorkbook["untitled"];
  extra_columns: string[];
  sheets: string[];
  notes: string[];
  attendance?: string;
};

export const parseWorkbook = async (data: Uint8Array) =>
  looksLikeRequirements(data) ? parseRequirementWorkbook(data) : parseMetricsWorkbook(data);
