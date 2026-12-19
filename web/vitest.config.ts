import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { emulatorTestFiles } from "./tests/support/emulator-files";

const root = fileURLToPath(new URL("./", import.meta.url));
// Tests that talk to the Firebase emulators say so by setting
// FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST. Sorting by that marker
// keeps the split in one rule: a new emulator test cannot be forgotten in a
// hand-kept exclude list and then hang `npm test` on timeouts.
const emulator = emulatorTestFiles(root);

export default defineConfig({
  resolve: { alias: { "@": root } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/**/*.test.{ts,tsx}"], exclude: emulator },
      },
      {
        extends: true,
        test: {
          name: "emulator",
          include: emulator.length ? emulator : ["tests/__no_emulator_tests__"],
          globalSetup: ["tests/support/require-emulators.ts"],
        },
      },
    ],
  },
});
