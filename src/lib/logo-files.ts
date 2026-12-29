import { base64 } from "./file-type";
import { readLogo } from "./reports/logo";

export const MAX_LOGO = 1024 * 1024;
export type LogoFile = { name: string; data: Uint8Array };
type Named = { id: string; name: string; spellings: string[] };

/** What is wrong with this picture, or nothing when it can be a logo. */
export function logoProblem(data: Uint8Array): string | undefined {
  if (data.length > MAX_LOGO) return "Use a picture under 1 MB.";
  const logo = readLogo(data);
  if (!logo || logo.width < 20 || logo.height < 20 || Math.max(logo.width, logo.height) > 6000)
    return "Use a PNG or JPEG picture between 20 and 6,000 pixels on each side.";
}

/** Letters and digits only, so "Verisk ISO.png" fits the account "Verisk/ISO". */
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Finds the account that each file is named after. A name that fits several accounts, or a second
 * file for one account, is left out, because a guess could put a logo on the wrong account. */
export function matchLogos(files: LogoFile[], accounts: Named[]) {
  const matched: { account: Named; file: LogoFile; url: string }[] = [];
  const skipped: { name: string; why: string }[] = [];
  for (const file of files) {
    const key = plain(file.name.replace(/\.[^.]*$/, ""));
    const own = accounts.filter((a) => plain(a.name) === key);
    const found = own.length
      ? own
      : accounts.filter((a) => a.spellings.some((s) => plain(s) === key));
    const problem = logoProblem(file.data);
    const why = problem
      ? problem
      : !key || !found.length
        ? "No account has this name."
        : found.length > 1
          ? "More than one account has this name."
          : matched.some((m) => m.account.id === found[0].id)
            ? `Another file is already chosen for ${found[0].name}.`
            : null;
    if (why) skipped.push({ name: file.name, why });
    else {
      const type = file.data[0] === 0x89 ? "png" : "jpeg";
      const url = `data:image/${type};base64,${base64(file.data)}`;
      matched.push({ account: found[0], file, url });
    }
  }
  matched.sort((a, b) => a.account.name.localeCompare(b.account.name));
  return { matched, skipped };
}
