import { describe, expect, it } from "vitest";
import { matchLogos } from "@/lib/logo-files";

const png = (width = 200, height = 100) => {
  const b = Buffer.alloc(30);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return new Uint8Array(b);
};
const accounts = [
  { id: "1", name: "North/South", spellings: [] },
  { id: "2", name: "River Bank", spellings: ["Rivr Bank"] },
  { id: "3", name: "Twin", spellings: [] },
  { id: "4", name: "TWIN.", spellings: [] },
];
const match = (...names: string[]) =>
  matchLogos(
    names.map((name) => ({ name, data: png() })),
    accounts,
  );

describe("logos named after accounts", () => {
  it("ignores signs, spaces and capitals, and knows joined spellings", () => {
    const { matched, skipped } = match("north south.png", "RIVR-BANK.PNG");
    expect(matched.map((m) => m.account.id)).toEqual(["1", "2"]);
    expect(matched[0].url).toMatch(/^data:image\/png;base64,/);
    expect(skipped).toEqual([]);
  });
  it("never guesses", () => {
    const { matched, skipped } = match("River.png", "Twin.png", "River Bank.png", "Rivr Bank.jpg");
    expect(matched.map((m) => m.file.name)).toEqual(["River Bank.png"]);
    expect(skipped.map((s) => s.why)).toEqual([
      "No account has this name.",
      "More than one account has this name.",
      "Another file is already chosen for River Bank.",
    ]);
  });
  it("leaves out files that are not usable pictures", () => {
    const files = [
      { name: "Twin.png", data: new TextEncoder().encode("<svg onload=alert(1)>") },
      { name: "River Bank.png", data: png(9, 9) },
    ];
    expect(matchLogos(files, accounts).skipped).toHaveLength(2);
  });
});
