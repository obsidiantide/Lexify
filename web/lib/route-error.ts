/**
 * What an error boundary may show about the value it caught.
 *
 * Next.js passes `error.js` whatever was thrown: an `Error` with a `digest`
 * when a Server Component failed (the message is replaced in production, the
 * digest matches the server log), or any value at all when a Client Component
 * threw. Only a digest is safe and useful to show, so everything else is dropped.
 */
export function errorDigest(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const digest = (error as Error & { digest?: unknown }).digest;
  return typeof digest === "string" && digest.trim() !== "" ? digest.trim() : null;
}
