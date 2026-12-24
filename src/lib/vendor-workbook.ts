import "server-only";
import { readSheet } from "read-excel-file/node";
import writeExcelFile from "write-excel-file/node";
import { z } from "zod";
import { FileError, zipEntries } from "./source-file";

export const COLUMNS = [
  "Vendor Name",
  "Website",
  "Specializations",
  "Notes",
  "Contact Name",
  "Email",
  "Phone",
  "Designation",
  "Primary Contact",
] as const;

export type VendorRow = {
  row: number;
  vendor: string;
  website: string | null;
  specializations: string[];
  notes: string | null;
  contact: {
    name: string;
    email: string;
    phone: string | null;
    designation: string | null;
    primary: boolean;
  } | null;
};

const email = z.email().max(254);

/** Splits a typed list on commas, semicolons or new lines, without repeats. */
export const splitList = (value: string) => {
  const seen = new Map<string, string>();
  for (const item of value
    .split(/[,;\n]/)
    .map((v) => v.trim())
    .filter(Boolean))
    if (!seen.has(item.toLowerCase())) seen.set(item.toLowerCase(), item);
  return [...seen.values()];
};

/** Only web addresses, so a link can never run a script. */
export const cleanWebsite = (value: string): string | null | undefined => {
  if (!value.trim()) return null;
  const url = URL.parse(/^[a-z]+:/i.test(value.trim()) ? value.trim() : `https://${value.trim()}`);
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.href : undefined;
};

/** Reads the vendor template. Returns every problem at once, so one round of fixes is enough. */
export async function parseVendorWorkbook(
  data: Buffer,
): Promise<{ rows: VendorRow[]; problems: string[] }> {
  if (!zipEntries(data).includes("xl/workbook.xml"))
    throw new FileError("Upload an Excel file (.xlsx).");
  let sheet: unknown[][];
  try {
    sheet = (await readSheet(data)) as unknown[][];
  } catch {
    throw new FileError("This workbook could not be read.");
  }
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const header = (sheet[0] ?? []).map((h) => text(h).toLowerCase());
  const at = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c.toLowerCase())]));
  const missing = COLUMNS.filter((c) => at[c] < 0);
  if (missing.length)
    throw new FileError(
      `Missing columns: ${missing.join(", ")}. Download the template and copy your data into it.`,
    );
  if (sheet.length > 5001) throw new FileError("Import up to 5,000 rows at a time.");

  const problems: string[] = [];
  const seen = new Set<string>();
  const primaries = new Set<string>();
  const rows: VendorRow[] = [];
  sheet.slice(1).forEach((cells, i) => {
    const row = i + 2;
    const get = (c: (typeof COLUMNS)[number]) => text(cells[at[c]]);
    if (COLUMNS.every((c) => !get(c))) return;
    const fail = (message: string) => problems.push(`Row ${row}: ${message}`);
    const vendor = get("Vendor Name");
    if (!vendor) return fail("the vendor name is missing.");
    if (vendor.length > 200) return fail("the vendor name is too long.");
    const website = cleanWebsite(get("Website"));
    if (website === undefined) return fail(`"${get("Website")}" is not a web address.`);

    const address = get("Email").toLowerCase();
    let contact: VendorRow["contact"] = null;
    if (address) {
      if (!email.safeParse(address).success) return fail(`"${get("Email")}" is not a valid email.`);
      if (!get("Contact Name")) return fail("the contact name is missing.");
      const key = `${vendor.toLowerCase()}|${address}`;
      if (seen.has(key)) return fail(`${address} is listed twice for ${vendor}.`);
      seen.add(key);
      const flag = get("Primary Contact").toLowerCase();
      if (!["", "yes", "no", "y", "n", "true", "false"].includes(flag))
        return fail("Primary Contact must be Yes or No.");
      const primary = ["yes", "y", "true"].includes(flag);
      if (primary && primaries.has(vendor.toLowerCase()))
        return fail(`${vendor} has two primary contacts.`);
      if (primary) primaries.add(vendor.toLowerCase());
      contact = {
        name: get("Contact Name").slice(0, 200),
        email: address,
        phone: get("Phone").slice(0, 50) || null,
        designation: get("Designation").slice(0, 200) || null,
        primary,
      };
    } else if (get("Contact Name") || get("Phone")) {
      return fail("a contact needs an email address.");
    }
    rows.push({
      row,
      vendor,
      website,
      specializations: splitList(get("Specializations")),
      notes: get("Notes").slice(0, 5000) || null,
      contact,
    });
  });
  if (!rows.length && !problems.length) throw new FileError("The first sheet has no vendor rows.");
  return { rows, problems };
}

/** Every value is written as text, so nothing in a name can run as a formula. */
export async function buildVendorWorkbook(rows: (string | null)[][]): Promise<Buffer> {
  const header = COLUMNS.map((value) => ({
    value: value as string,
    fontWeight: "bold" as const,
    backgroundColor: "#1E2A5E",
    textColor: "#FFFFFF",
  }));
  const body = rows.map((r) => r.map((value) => (value ? { value, type: String } : null)));
  return writeExcelFile([header, ...body], {
    sheet: "Vendors",
    stickyRowsCount: 1,
    columns: [30, 28, 40, 40, 24, 32, 18, 22, 16].map((width) => ({ width })),
  }).toBuffer();
}
