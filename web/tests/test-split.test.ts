/**
 * The vitest config sorts tests into a "unit" and an "emulator" project. These
 * tests pin how that split is made and how the emulator project fails fast.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emulatorTestFiles } from "./support/emulator-files";
import requireEmulators, { missingEmulators, parseHost, reachable } from "./support/require-emulators";

const webRoot = fileURLToPath(new URL("../", import.meta.url));

describe("emulatorTestFiles", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "lexify-split-"));
    const put = (path: string, body: string) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), body);
    };
    put("tests/plain.test.ts", "it('adds', () => {});");
    put("tests/store.test.ts", 'process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";');
    put("tests/nested/auth.test.tsx", 'import x from "y";\nprocess.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";');
    put("tests/bucket.test.ts", 'process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";');
    put("tests/helper.ts", 'process.env.FIRESTORE_EMULATOR_HOST ??= "x";');
    put("tests/node_modules/dep.test.ts", 'process.env.FIRESTORE_EMULATOR_HOST ??= "x";');
    put("tests/reads-only.test.ts", "const host = process.env.FIRESTORE_EMULATOR_HOST;\n  process.env.FIRESTORE_EMULATOR_HOST ??= 'nested';");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("picks test files that point firebase at an emulator, nested ones too", () => {
    expect(emulatorTestFiles(root)).toEqual(["tests/bucket.test.ts", "tests/nested/auth.test.tsx", "tests/store.test.ts"]);
  });

  it("ignores helpers, node_modules, and files that only read the variable or set it inside a block", () => {
    const files = emulatorTestFiles(root);
    expect(files).not.toContain("tests/helper.ts");
    expect(files.some((f) => f.includes("node_modules"))).toBe(false);
    expect(files).not.toContain("tests/reads-only.test.ts");
  });

  it("classifies the repository's own emulator tests, including the ones the old exclude list missed", () => {
    const files = emulatorTestFiles(webRoot);
    for (const f of ["tests/rules.test.ts", "tests/refunds.test.ts", "tests/share-store.test.ts", "tests/scoring-lock.test.ts", "tests/storage-rules.test.ts"]) {
      expect(files).toContain(f);
    }
    expect(files).not.toContain("tests/scoring.test.ts");
    expect(files).not.toContain("tests/test-split.test.ts");
  });
});

describe("parseHost", () => {
  it("splits host and port", () => {
    expect(parseHost("127.0.0.1:8080")).toEqual({ host: "127.0.0.1", port: 8080 });
    expect(parseHost("localhost:9099")).toEqual({ host: "localhost", port: 9099 });
    expect(parseHost("[::1]:8080")).toEqual({ host: "::1", port: 8080 });
  });

  it("rejects addresses without a valid port", () => {
    for (const bad of ["127.0.0.1", ":8080", "host:", "host:0", "host:70000", "host:80a"]) {
      expect(() => parseHost(bad), bad).toThrow(/host:port/);
    }
  });
});

describe("emulator check", () => {
  let server: Server;
  let openPort: number;
  let closedPort: number;
  beforeAll(async () => {
    server = createServer((s) => s.end());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    openPort = (server.address() as { port: number }).port;
    // A port that was free a moment ago: listen, read it, close.
    const probe = createServer();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
    closedPort = (probe.address() as { port: number }).port;
    await new Promise((r) => probe.close(r));
  });
  afterAll(() => new Promise((r) => server.close(r)));

  it("sees a listening port as reachable and a closed one as not", async () => {
    expect(await reachable("127.0.0.1", openPort)).toBe(true);
    expect(await reachable("127.0.0.1", closedPort)).toBe(false);
  });

  it("names only the emulators that do not answer, at the addresses from the environment", async () => {
    const env = {
      FIRESTORE_EMULATOR_HOST: `127.0.0.1:${openPort}`,
      FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${closedPort}`,
      FIREBASE_STORAGE_EMULATOR_HOST: `127.0.0.1:${openPort}`,
    };
    expect(await missingEmulators(env)).toEqual([`Auth emulator at 127.0.0.1:${closedPort}`]);
    const noStorage = { ...env, FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${openPort}`, FIREBASE_STORAGE_EMULATOR_HOST: `127.0.0.1:${closedPort}` };
    expect(await missingEmulators(noStorage)).toEqual([`Storage emulator at 127.0.0.1:${closedPort}`]);
    const all = { ...env, FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${openPort}` };
    expect(await missingEmulators(all)).toEqual([]);
  });

  it("stops the emulator project with one message that says how to run the tests", async () => {
    const saved = { ...process.env };
    process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${closedPort}`;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${closedPort}`;
    process.env.FIREBASE_STORAGE_EMULATOR_HOST = `127.0.0.1:${closedPort}`;
    try {
      await expect(requireEmulators()).rejects.toThrow(/Firestore emulator at .*Auth emulator at .*Storage emulator at[\s\S]*npm run test:emulators/);
    } finally {
      process.env = saved;
    }
  });
});
