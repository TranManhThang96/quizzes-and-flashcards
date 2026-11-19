import type { VocabItem } from "../../api/types";
import { SpeakButton } from "../SpeakButton";
import { Drawer } from "../ui/Drawer";

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

export function VocabSheet({
  item,
  onClose,
}: {
  item: VocabItem | null;
  onClose: () => void;
}) {
  const content = item?.content ?? {};
  const word = text(content, "word");
  const examples = Array.isArray(content.examples)
    ? content.examples.filter((entry): entry is string => typeof entry === "string")
    : [];

  return (
    <Drawer open={item !== null} onClose={onClose} title="Từ vựng">
      <div className="grid gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-3xl font-semibold">{word}</p>
            <p className="text-muted">
              {text(content, "part_of_speech")} {text(content, "ipa")}
            </p>
          </div>
          {word ? <SpeakButton text={word} /> : null}
        </div>
        <p className="text-lg">{text(content, "meaning")}</p>
        {examples.length > 0 ? (
          <div>
            <h3 className="text-sm font-medium text-muted">Ví dụ</h3>
            <ul className="mt-1 grid list-disc gap-1 pl-5">
              {examples.map((example) => (
                <li key={example}>{example}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-sm text-muted">Chủ đề: {item?.topic_name}</p>
      </div>
    </Drawer>
  );
}
