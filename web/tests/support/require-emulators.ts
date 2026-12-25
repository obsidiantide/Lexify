import { connect } from "node:net";

/** Where the emulator tests expect Firestore, Auth and Storage (see firebase.json). */
export const EMULATORS = [
  { name: "Firestore", env: "FIRESTORE_EMULATOR_HOST", fallback: "127.0.0.1:8080" },
  { name: "Auth", env: "FIREBASE_AUTH_EMULATOR_HOST", fallback: "127.0.0.1:9099" },
  { name: "Storage", env: "FIREBASE_STORAGE_EMULATOR_HOST", fallback: "127.0.0.1:9199" },
] as const;

export function parseHost(value: string): { host: string; port: number } {
  const at = value.lastIndexOf(":");
  const port = Number(value.slice(at + 1));
  if (at <= 0 || !Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`Not a host:port address: "${value}"`);
  return { host: value.slice(0, at).replace(/^\[|\]$/g, ""), port };
}

/** Resolves true when something accepts a TCP connection at host:port. */
export function reachable(host: string, port: number, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** Lists the emulators that are not answering, as human-readable lines. */
export async function missingEmulators(env: Record<string, string | undefined> = process.env): Promise<string[]> {
  const checks = EMULATORS.map(async ({ name, env: key, fallback }) => {
    const address = env[key] || fallback;
    const { host, port } = parseHost(address);
    return (await reachable(host, port)) ? null : `${name} emulator at ${address}`;
  });
  return (await Promise.all(checks)).filter((line): line is string => line !== null);
}

/**
 * Global setup of the "emulator" vitest project: stop at once with one clear
 * message instead of letting every emulator test run into its 5 s timeout.
 */
export default async function requireEmulators() {
  const missing = await missingEmulators();
  if (missing.length === 0) return;
  throw new Error(
    `Emulator tests need the Firebase emulators, but nothing answers at: ${missing.join(", ")}.\n` +
      `Run \`npm run test:emulators\` (starts and stops them), or \`npm run emulators\` in another terminal, ` +
      `or run only the unit tests with \`npm test\`.`,
  );
}
