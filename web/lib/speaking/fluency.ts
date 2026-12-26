/**
 * Fluency measures of a Speaking attempt, counted from the automatic
 * transcripts and recording lengths. They are facts about the recording, not a
 * band: the examiner (the AI grader) weighs them, and the student sees them
 * next to the feedback.
 *
 * Pure functions, so the review page, the grader prompt and the tests share
 * one definition.
 */

/** Hesitation sounds. Always fillers, whatever the context. */
const HESITATIONS = new Set(["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "eh", "hmm", "mm", "mmm"]);
/**
 * Two-word fillers. "Like", "kind of" and "sort of" are left out on purpose:
 * in "I like tea" or "a kind of fruit" they are ordinary words, and a
 * transcript cannot tell the two uses apart.
 */
const FILLER_PHRASES = new Set(["you know", "i mean"]);
/** Doubled words that are correct English, not a stumble. */
const LEGIT_DOUBLES = new Set(["had", "that"]);

/** Below this rate an answer sounds hesitant; above the upper one it is hard to follow. Words per minute. */
export const PACE_SLOW_BELOW = 90;
export const PACE_FAST_ABOVE = 170;
/** Answers shorter than this give no meaningful rate (a tap on the button, a cut-off recording). */
const MIN_SECONDS = 5;

export type Pace = "slow" | "steady" | "fast";

export type FluencyMeasures = {
  words: number;
  seconds: number;
  /** Words per minute over the whole recording, pauses included; null when the recording is too short. */
  wordsPerMinute: number | null;
  pace: Pace | null;
  /** Hesitation sounds and fixed filler phrases. */
  fillers: number;
  /** A word said twice in a row ("I I think"). */
  repeats: number;
};

export type FluencyAnswer = { part: number; index: number; transcript: string; durationSec: number };

export type FluencyReport = { answers: (FluencyMeasures & { part: number; index: number })[]; overall: FluencyMeasures };

/** Lower-case words of a transcript, punctuation dropped, apostrophes kept ("don't"). */
export function tokens(transcript: string): string[] {
  return (transcript.toLowerCase().match(/[a-z0-9]+(?:['’][a-z]+)*/g) ?? []).map((w) => w.replace(/’/g, "'"));
}

export function paceOf(wordsPerMinute: number | null): Pace | null {
  if (wordsPerMinute == null) return null;
  if (wordsPerMinute < PACE_SLOW_BELOW) return "slow";
  return wordsPerMinute > PACE_FAST_ABOVE ? "fast" : "steady";
}

function rate(words: number, seconds: number): number | null {
  return seconds >= MIN_SECONDS ? Math.round(words / (seconds / 60)) : null;
}

/** Measures of one transcript. Fillers count as spoken words: they take time, as in the recording. */
export function measure(transcript: string, durationSec: number): FluencyMeasures {
  const ws = tokens(transcript);
  let fillers = 0;
  let repeats = 0;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (HESITATIONS.has(w)) fillers++;
    else if (i > 0 && FILLER_PHRASES.has(`${ws[i - 1]} ${w}`)) fillers++;
    // A repeated hesitation ("um um") is already two fillers, not also a repeat.
    else if (i > 0 && ws[i - 1] === w && !LEGIT_DOUBLES.has(w)) repeats++;
  }
  const seconds = Math.max(0, durationSec);
  const wordsPerMinute = rate(ws.length, seconds);
  return { words: ws.length, seconds: Math.round(seconds), wordsPerMinute, pace: paceOf(wordsPerMinute), fillers, repeats };
}

/**
 * Measures of every answer, in exam order, and of the attempt as a whole. The
 * overall rate is total words over total time, so a long Part 2 answer weighs
 * more than a short Part 1 one, as it does for the listener.
 */
export function fluencyReport(answers: FluencyAnswer[]): FluencyReport {
  const sorted = [...answers].sort((a, b) => a.part - b.part || a.index - b.index);
  const each = sorted.map((a) => ({ part: a.part, index: a.index, ...measure(a.transcript, a.durationSec) }));
  const sum = (key: "words" | "fillers" | "repeats") => each.reduce((s, a) => s + a[key], 0);
  const seconds = sorted.reduce((s, a) => s + Math.max(0, a.durationSec), 0);
  const words = sum("words");
  const wordsPerMinute = rate(words, seconds);
  return {
    answers: each,
    overall: { words, seconds: Math.round(seconds), wordsPerMinute, pace: paceOf(wordsPerMinute), fillers: sum("fillers"), repeats: sum("repeats") },
  };
}

/** Fillers per 100 words, one decimal; 0 for an empty answer. */
export function fillersPer100(m: Pick<FluencyMeasures, "words" | "fillers">): number {
  return m.words ? Math.round((m.fillers / m.words) * 1000) / 10 : 0;
}
