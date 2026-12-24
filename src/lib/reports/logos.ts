import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Tx } from "../db";
import { readLogo, type Logos } from "./deck";

const LOGOS = join(process.cwd(), "templates/logos");
/** Account logos from the team's own presentations, by account name in lower case. */
const deckLogos = async (): Promise<Record<string, string>> =>
  JSON.parse(await readFile(join(LOGOS, "logos.json"), "utf8"));
const deckLogo = (file: string) => readFile(join(LOGOS, file));

/** An uploaded logo comes first, then the one from the presentations, under any joined spelling. */
export async function accountLogos(tx: Tx, names: string[]): Promise<Logos> {
  const logos: Logos = new Map();
  const fromDecks = await deckLogos();
  const rows = await tx`
    select n.name as shown, a.name, f.data from account_names n join accounts a on a.id = n.id
    left join stored_files f on f.path = a.logo_path
    where n.name = any(${names}) order by (f.data is null), (a.id <> n.account_id)`;
  for (const r of rows) {
    const file = fromDecks[r.name.toLowerCase()];
    if (logos.has(r.shown.toLowerCase()) || (!r.data && !file)) continue;
    const logo = readLogo(r.data ?? (await deckLogo(file)));
    if (logo) logos.set(r.shown.toLowerCase(), logo);
  }
  return logos;
}
