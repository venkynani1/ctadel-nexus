// Puts the private master files into one binary that is built into the server code. They are never
// among the public files. Runs before every build.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const FROM = "templates";
const TO = "src/worker/generated";
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const path = join(dir, n);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const files: Record<string, [offset: number, length: number]> = {};
const parts: Buffer[] = [];
let offset = 0;
for (const path of walk(FROM).sort()) {
  const data = readFileSync(path);
  files[relative(FROM, path).split(sep).join("/")] = [offset, data.length];
  parts.push(data);
  offset += data.length;
}
mkdirSync(TO, { recursive: true });
writeFileSync(join(TO, "templates.bin"), Buffer.concat(parts));
writeFileSync(
  join(TO, "templates.json"),
  JSON.stringify({ files, logos: JSON.parse(readFileSync("templates/logos/logos.json", "utf8")) }),
);
console.log(`Packed ${Object.keys(files).length} templates, ${Math.round(offset / 1024)} KB.`);
