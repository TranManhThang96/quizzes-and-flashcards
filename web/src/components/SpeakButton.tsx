import { useSpeech } from "../hooks/useSpeech";
import { Button } from "./ui";

export function SpeakButton({ text }: { text: string }) {
  const { canSpeak, speak } = useSpeech();
  if (!canSpeak) return null;
  return (
    <Button variant="secondary" onClick={() => speak(text)} aria-label={`Nghe phát âm: ${text}`}>
      Nghe
    </Button>
  );
}
