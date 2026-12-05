"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Square, Volume2 } from "lucide-react";
import { useI18n } from "@/components/i18n";
import { prepareSpeechText, speakInBrowser, speechSupported, stopSpeaking } from "@/lib/speech";

type Popup = { text: string; top: number; left: number };

const noSubscribe = () => () => {};

/**
 * Wraps lesson text: when the learner selects a word or sentence inside it, a
 * "Listen" button appears above the selection and reads it aloud in English.
 * Browsers without speech synthesis see the text unchanged.
 */
export function ListenSelection({ children }: { children: React.ReactNode }) {
  const { m } = useI18n();
  const t = m.listen;
  // Server render and the first client render agree on false, so hydration never mismatches.
  const supported = useSyncExternalStore(noSubscribe, () => speechSupported(), () => false);
  const box = useRef<HTMLDivElement>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!supported) return;
    function onSelectionChange() {
      const root = box.current;
      const sel = document.getSelection();
      if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return setPopup(null);
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return setPopup(null);
      const prepared = prepareSpeechText(sel.toString());
      if (!prepared) return setPopup(null);
      const r = range.getBoundingClientRect();
      const b = root.getBoundingClientRect();
      // Centre over the selection, kept inside the lesson card.
      const left = Math.min(Math.max(r.left + r.width / 2 - b.left, 48), Math.max(b.width - 48, 48));
      setPopup({ text: prepared.text, top: r.top - b.top, left });
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [supported]);

  // Leaving the lesson stops the voice.
  useEffect(() => stopSpeaking, []);

  function toggle() {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (popup && speakInBrowser(popup.text, { onDone: () => setSpeaking(false) })) setSpeaking(true);
  }

  return (
    <div ref={box} className="relative">
      {supported && (
        <p className="mb-4 flex items-center gap-2 text-sm text-muted">
          <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" /> {t.hint}
        </p>
      )}
      {children}
      {popup && (
        <button
          type="button"
          // Keep the text selected when the button is pressed.
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggle}
          className="btn-primary absolute z-10 -translate-x-1/2 -translate-y-full px-3 py-1.5 text-sm shadow-lg"
          style={{ top: popup.top - 8, left: popup.left }}
        >
          {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
          {speaking ? t.stop : t.button}
        </button>
      )}
    </div>
  );
}
