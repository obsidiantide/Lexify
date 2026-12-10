import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Manrope for generated Open Graph images (Latin, Azerbaijani and Cyrillic). Read from disk at request time. */
export async function ogFonts() {
  const dir = join(process.cwd(), "assets/fonts");
  const load = (file: string) => readFile(join(dir, file));
  const sets = ["latin", "latin-ext", "cyrillic"];
  const out: { name: string; data: Buffer; weight: 500 | 700; style: "normal" }[] = [];
  for (const set of sets) {
    out.push({ name: "Manrope", data: await load(`manrope-${set}-700-normal.woff`), weight: 700, style: "normal" });
    out.push({ name: "Manrope", data: await load(`manrope-${set}-500-normal.woff`), weight: 500, style: "normal" });
  }
  return out;
}
