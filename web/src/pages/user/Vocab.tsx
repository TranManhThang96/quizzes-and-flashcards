import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../../api/endpoints";
import { SpeakButton } from "../../components/SpeakButton";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

interface VocabContent {
  word?: string;
  part_of_speech?: string;
  meaning?: string;
  ipa?: string;
  examples?: string[];
}

/** The API has no vocab endpoint: this lists vocab cards from the study queue. */
export default function Vocab() {
  const [visit] = useState(() => Date.now());
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, visit }),
    queryFn: () => userApi.queue({ limit: 100 }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (queue.isPending) return <Spinner />;
  if (queue.isError) return <ErrorNote error={queue.error} />;

  const words = queue.data.filter((card) => card.kind === "vocab");
  return (
    <div className="grid gap-4">
      <PageTitle>Từ vựng</PageTitle>
      <p className="text-muted">Từ vựng trong hàng đợi ôn hôm nay.</p>
      {words.length === 0 ? <Card>Hôm nay không có từ vựng nào trong hàng đợi.</Card> : null}
      <ul className="grid gap-3">
        {words.map((card) => {
          const content = card.content as VocabContent;
          return (
            <li key={card.item_id}>
              <Card className="grid gap-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-xl font-semibold">{content.word}</p>
                    <p className="text-sm text-muted">
                      {content.part_of_speech} {content.ipa}
                    </p>
                  </div>
                  {content.word ? <SpeakButton text={content.word} /> : null}
                </div>
                <p>{content.meaning}</p>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
