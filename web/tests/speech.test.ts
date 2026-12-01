import { describe, expect, it, vi } from "vitest";
import {
  MAX_SPEECH_CHARS,
  SPEECH_LANG,
  SPEECH_RATE,
  pickVoice,
  prepareSpeechText,
  speak,
  speechSupported,
  type UtteranceLike,
  type VoiceLike,
} from "@/lib/speech";

const voice = (lang: string, name: string, extra: Partial<VoiceLike> = {}): VoiceLike => ({
  lang,
  name,
  localService: false,
  default: false,
  ...extra,
});

describe("prepareSpeechText", () => {
  it("collapses whitespace and trims", () => {
    expect(prepareSpeechText("  make a\n\n  decision \t")).toEqual({ text: "make a decision", truncated: false });
  });

  it("removes markdown markers that leak into a selection", () => {
    expect(prepareSpeechText("**heavy traffic** and *highly recommend*")?.text).toBe("heavy traffic and highly recommend");
    expect(prepareSpeechText("## Collocations | `phrase`")?.text).toBe("Collocations phrase");
  });

  it("keeps apostrophes, hyphens and sentence punctuation", () => {
    expect(prepareSpeechText("It's a well-known fact, isn't it?")?.text).toBe("It's a well-known fact, isn't it?");
  });

  it("returns null when there is nothing English to read", () => {
    expect(prepareSpeechText("")).toBeNull();
    expect(prepareSpeechText("   \n ")).toBeNull();
    expect(prepareSpeechText("7.5 — 2026!")).toBeNull();
    expect(prepareSpeechText("принять решение")).toBeNull();
  });

  it("keeps text at exactly the limit whole", () => {
    const text = "a".repeat(MAX_SPEECH_CHARS);
    expect(prepareSpeechText(text)).toEqual({ text, truncated: false });
  });

  it("cuts long text at a word boundary", () => {
    const words = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");
    const out = prepareSpeechText(words, 30);
    expect(out?.truncated).toBe(true);
    expect(out?.text).toBe("word0 word1 word2 word3 word4");
    expect(out!.text.length).toBeLessThanOrEqual(30);
  });

  it("keeps a word that ends exactly at the limit", () => {
    expect(prepareSpeechText("abcde fghij klm", 11)).toEqual({ text: "abcde fghij", truncated: true });
  });

  it("hard-cuts a single word longer than the limit", () => {
    expect(prepareSpeechText("x".repeat(50), 10)).toEqual({ text: "x".repeat(10), truncated: true });
  });
});

describe("pickVoice", () => {
  it("prefers the exact language over other English voices", () => {
    const voices = [voice("en-US", "US"), voice("en-GB", "UK"), voice("en-AU", "AU")];
    expect(pickVoice(voices, "en-GB")?.name).toBe("UK");
  });

  it("falls back to another English voice", () => {
    const voices = [voice("ru-RU", "RU"), voice("en-US", "US")];
    expect(pickVoice(voices, "en-GB")?.name).toBe("US");
  });

  it("never picks a non-English voice, even the default one", () => {
    expect(pickVoice([voice("ru-RU", "RU", { default: true, localService: true }), voice("az-AZ", "AZ")])).toBeNull();
    expect(pickVoice([])).toBeNull();
  });

  it("matches Android-style and differently-cased language tags", () => {
    expect(pickVoice([voice("en_US", "US"), voice("EN_gb", "UK")], "en-GB")?.name).toBe("UK");
  });

  it("accepts a bare 'en' voice as English", () => {
    expect(pickVoice([voice("en", "Plain")], "en-GB")?.name).toBe("Plain");
  });

  it("does not treat languages that merely start with 'en' as English", () => {
    // Hypothetical tag sharing the first letters: only "en" or "en-*" count.
    expect(pickVoice([voice("eng-XX", "Fake")], "en-GB")).toBeNull();
  });

  it("prefers an on-device voice within the same language", () => {
    const voices = [voice("en-GB", "Network"), voice("en-GB", "Local", { localService: true })];
    expect(pickVoice(voices)?.name).toBe("Local");
  });

  it("but an exact-language network voice still beats a local voice of another accent", () => {
    const voices = [voice("en-US", "LocalUS", { localService: true, default: true }), voice("en-GB", "NetworkUK")];
    expect(pickVoice(voices, "en-GB")?.name).toBe("NetworkUK");
  });

  it("uses the browser default to break a tie, then the original order", () => {
    expect(pickVoice([voice("en-GB", "A"), voice("en-GB", "B", { default: true })])?.name).toBe("B");
    expect(pickVoice([voice("en-GB", "A"), voice("en-GB", "B")])?.name).toBe("A");
  });

  it("defaults to British English", () => {
    expect(SPEECH_LANG).toBe("en-GB");
    expect(pickVoice([voice("en-US", "US"), voice("en-GB", "UK")])?.name).toBe("UK");
  });
});

type FakeUtterance = UtteranceLike & { text: string };

function fakeSynth(voices: VoiceLike[]) {
  const spoken: FakeUtterance[] = [];
  const synth = {
    getVoices: () => voices,
    speak: vi.fn((u: FakeUtterance) => spoken.push(u)),
    cancel: vi.fn(),
  };
  const make = (text: string): FakeUtterance => ({ text, lang: "", rate: 1, voice: null, onend: null, onerror: null });
  return { synth, make, spoken };
}

describe("speak", () => {
  it("cancels what is playing, then speaks the cleaned text with the chosen voice", () => {
    const uk = voice("en-GB", "UK");
    const { synth, make, spoken } = fakeSynth([voice("en-US", "US"), uk]);
    expect(speak(synth, make, "  **make a decision** ")).toBe(true);
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(synth.cancel.mock.invocationCallOrder[0]).toBeLessThan(synth.speak.mock.invocationCallOrder[0]);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatchObject({ text: "make a decision", lang: "en-GB", rate: SPEECH_RATE, voice: uk });
  });

  it("sets only the language when no English voice is installed", () => {
    const { synth, make, spoken } = fakeSynth([voice("ru-RU", "RU")]);
    speak(synth, make, "hello");
    expect(spoken[0].voice).toBeNull();
    expect(spoken[0].lang).toBe("en-GB");
  });

  it("passes a custom rate and language through", () => {
    const { synth, make, spoken } = fakeSynth([voice("en-US", "US")]);
    speak(synth, make, "hello", { rate: 0.95, lang: "en-US" });
    expect(spoken[0]).toMatchObject({ rate: 0.95, lang: "en-US" });
    expect(spoken[0].voice?.name).toBe("US");
  });

  it("does nothing, not even cancel, when there is nothing to read", () => {
    const { synth, make, spoken } = fakeSynth([voice("en-GB", "UK")]);
    expect(speak(synth, make, "  ...  ")).toBe(false);
    expect(synth.cancel).not.toHaveBeenCalled();
    expect(spoken).toHaveLength(0);
  });

  it("calls onDone once whether the speech ends or fails", () => {
    const { synth, make, spoken } = fakeSynth([]);
    const onDone = vi.fn();
    speak(synth, make, "hello", { onDone });
    const u = spoken[0] as unknown as { onend: () => void; onerror: () => void };
    u.onerror();
    u.onend();
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("speechSupported", () => {
  it("is false on the server and without the API", () => {
    expect(speechSupported(undefined)).toBe(false);
    expect(speechSupported({})).toBe(false);
    expect(speechSupported({ speechSynthesis: {} })).toBe(false);
  });

  it("is true when both the engine and the utterance constructor exist", () => {
    expect(speechSupported({ speechSynthesis: {}, SpeechSynthesisUtterance: function () {} })).toBe(true);
  });
});
