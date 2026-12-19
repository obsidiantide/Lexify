/**
 * Spoken time warnings for timed tests. The clock in the test header is
 * silent for screen readers (a `timer` role is not a live region, and
 * reading it every second would drown out the questions), so instead we
 * announce a few milestones once each, like an invigilator would.
 */

/** Minutes left at which a warning is announced, largest first. */
export const TIME_WARNING_MINUTES = [10, 5, 1] as const;

/**
 * The milestone (in minutes) crossed when the clock moved from `previous` to
 * `current` seconds left, or null if none was crossed.
 *
 * - `previous` is null on the first tick: a test opened or reloaded with
 *   4 minutes left announces nothing, because nothing changed for the student.
 * - A throttled background tab can skip many seconds at once; if it jumps past
 *   several milestones, only the smallest one is announced (the newest news).
 * - When the clock reaches zero the test announces "time is up" by itself, so
 *   zero is not a milestone here.
 */
export function crossedTimeWarning(previous: number | null, current: number): number | null {
  if (previous == null || current <= 0 || current >= previous) return null;
  let crossed: number | null = null;
  for (const minutes of TIME_WARNING_MINUTES) {
    const at = minutes * 60;
    if (previous > at && current <= at) crossed = minutes;
  }
  return crossed;
}
