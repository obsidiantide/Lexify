/**
 * Pronunciation through the browser's Web Speech API (speechSynthesis).
 *
 * Everything here is plain functions over small interfaces instead of the DOM
 * globals, so the logic (which text to read, which voice to use) is unit-tested
 * without a browser. The React side lives in components/ListenSelection.tsx.
 */

/** IELTS is a British exam, so British English is tried first, then any English voice. */
export const SPEECH_LANG = "en-GB";
/** Slightly slower than normal speech: learners listen for individual sounds. */
export const SPEECH_RATE = 0.9;
/** Longer selections are cut: speech synthesis is for words and sentences, not whole lessons. */
export const MAX_SPEECH_CHARS = 300;

/** The parts of SpeechSynthesisVoice we rely on. */
export interface VoiceLike {
  lang: string;
  name: string;
  localService: boolean;
  default: boolean;
}

/** The parts of SpeechSynthesisUtterance we set. */
export interface UtteranceLike<V extends VoiceLike = VoiceLike> {
  lang: string;
  rate: number;
  voice: V | null;
  onend: ((this: never, ev: never) => unknown) | null;
  onerror: ((this: never, ev: never) => unknown) | null;
}

/** The parts of window.speechSynthesis we call. */
export interface SynthLike<V extends VoiceLike = VoiceLike, U extends UtteranceLike<V> = UtteranceLike<V>> {
  getVoices(): V[];
  speak(utterance: U): void;
  cancel(): void;
}

export interface PreparedText {
  text: string;
  truncated: boolean;
}

/**
 * Turns a raw text selection into something worth reading aloud.
 * Returns null when there is nothing English to pronounce (empty, only digits or
 * punctuation, or text in another script such as a Russian translation).
 */
export function prepareSpeechText(raw: string, maxChars = MAX_SPEECH_CHARS): PreparedText | null {
  const text = raw
    // Markdown markers that can leak into a selection (bold, italics, code, headings).
    .replace(/[*_`#>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[A-Za-z]/.test(text)) return null;
  if (text.length <= maxChars) return { text, truncated: false };
  // Cut at the last space before the limit so a word is never read half-way.
  const head = text.slice(0, maxChars + 1);
  const space = head.lastIndexOf(" ");
  const cut = space > 0 ? head.slice(0, space) : text.slice(0, maxChars);
  return { text: cut.trim(), truncated: true };
}

/** "en_GB" (Android) and "EN-gb" both become "en-gb". */
function normaliseLang(lang: string): string {
  return lang.replace(/_/g, "-").toLowerCase();
}

/**
 * Chooses the voice for `lang` (for example "en-GB"):
 *  1. a voice for exactly that language beats any other English voice;
 *  2. any English voice beats a non-English one, which is never chosen;
 *  3. within a group, an on-device voice beats a network one (it starts faster and works offline),
 *     then the browser's default voice wins, then the original order is kept.
 * Returns null when there is no English voice: the caller then only sets `utterance.lang`
 * and leaves the choice to the browser.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang = SPEECH_LANG): V | null {
  const wanted = normaliseLang(lang);
  const base = wanted.split("-")[0];
  let best: V | null = null;
  let bestScore = 0;
  for (const voice of voices) {
    const vl = normaliseLang(voice.lang);
    let score = vl === wanted ? 4 : vl === base || vl.startsWith(`${base}-`) ? 2 : 0;
    if (score === 0) continue;
    if (voice.localService) score += 1;
    if (voice.default) score += 0.5;
    // Strictly greater: on a tie the earlier voice stays.
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  return best;
}

export interface SpeakOptions {
  lang?: string;
  rate?: number;
  /** Called once when the speech finishes, fails or is cancelled. */
  onDone?: () => void;
}

/**
 * Reads `text` aloud. Anything already speaking is cancelled first: browsers queue
 * utterances, and a learner who selects a new word wants to hear that word now.
 * Returns false (and speaks nothing) when the text has nothing to pronounce.
 */
export function speak<V extends VoiceLike, U extends UtteranceLike<V>>(
  synth: SynthLike<V, U>,
  makeUtterance: (text: string) => U,
  raw: string,
  { lang = SPEECH_LANG, rate = SPEECH_RATE, onDone }: SpeakOptions = {},
): boolean {
  const prepared = prepareSpeechText(raw);
  if (!prepared) return false;
  synth.cancel();
  const utterance = makeUtterance(prepared.text);
  utterance.lang = lang;
  utterance.rate = rate;
  utterance.voice = pickVoice(synth.getVoices(), lang);
  if (onDone) {
    let called = false;
    const done = () => {
      if (called) return;
      called = true;
      onDone();
    };
    utterance.onend = done;
    utterance.onerror = done;
  }
  synth.speak(utterance);
  return true;
}

/** True when the browser can speak (false on the server and in browsers without the API). */
export function speechSupported(win: unknown = typeof window === "undefined" ? undefined : window): boolean {
  if (!win || typeof win !== "object") return false;
  return "speechSynthesis" in win && "SpeechSynthesisUtterance" in win;
}

/** speak() wired to the real browser API. Does nothing where speech is not supported. */
export function speakInBrowser(raw: string, options?: SpeakOptions): boolean {
  if (!speechSupported()) return false;
  return speak(window.speechSynthesis, (text) => new SpeechSynthesisUtterance(text), raw, options);
}

/** Stops any speech in progress. */
export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}
