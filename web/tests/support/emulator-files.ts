import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * An emulator test declares where its emulator is, at the top level of the
 * file, before it imports firebase: `process.env.FIRESTORE_EMULATOR_HOST ??= "…"`.
 * That line is what sorts a file into the emulator project.
 */
export const EMULATOR_MARKER = /^process\.env\.(FIRESTORE|FIREBASE_AUTH|FIREBASE_STORAGE)_EMULATOR_HOST \?\?=/m;

const TEST_FILE = /\.test\.tsx?$/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(path);
    return TEST_FILE.test(e.name) ? [path] : [];
  });
}

/**
 * Test files under `<root>/tests` that use the Firebase emulators, as paths
 * relative to root with forward slashes (the form vitest include/exclude take).
 */
export function emulatorTestFiles(root: string): string[] {
  return walk(join(root, "tests"))
    .filter((file) => EMULATOR_MARKER.test(readFileSync(file, "utf8")))
    .map((file) => relative(root, file).split(sep).join("/"))
    .sort();
}
