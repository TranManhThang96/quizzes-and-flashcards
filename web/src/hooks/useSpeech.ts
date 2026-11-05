import { useCallback, useEffect, useState } from "react";
import { pickEnglishVoice } from "../lib/speech";

const supported = typeof window !== "undefined" && "speechSynthesis" in window;

/**
 * `voice` is null until the browser has loaded voices (Chrome fires
 * `voiceschanged` late) and stays null when no English voice exists; callers
 * hide the speak button in both cases.
 */
export function useSpeech() {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const refresh = () => setVoice(pickEnglishVoice(synth.getVoices()));
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => {
      synth.removeEventListener("voiceschanged", refresh);
      synth.cancel();
    };
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !voice) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    },
    [voice],
  );

  return { canSpeak: voice !== null, speak };
}
