import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, Field, LinkButton, PageTitle, Spinner, inputClass } from "../../components/ui";
import { LEVELS } from "../../lib/levels";
import { orderForDisplay, summarizeQueue, summaryText } from "../../lib/queue";

const BATCH = 30;

export default function Study() {
  // Filters live in the URL, so a link like /study?topic_id=3&level=easy works.
  const [params, setParams] = useSearchParams();
  const topicId = Number(params.get("topic_id")) || undefined;
  const level = LEVELS.find((value) => value === params.get("level"));
  // The queue is fetched once per visit and filter: refetching mid-session would reshuffle new cards.
  const [visit] = useState(() => Date.now());

  const topics = useQuery({ queryKey: qk.topics, queryFn: userApi.topics });
  const query = { limit: BATCH, topic_id: topicId, level };
  const queue = useQuery({
    queryKey: qk.queue({ ...query, visit }),
    queryFn: () => userApi.queue(query),
    staleTime: Infinity,
    gcTime: 0,
  });

  const setFilter = (key: "topic_id" | "level", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const cards = queue.data ? orderForDisplay(queue.data) : [];

  return (
    <div className="grid gap-4">
      <PageTitle>Học</PageTitle>
      <div className="grid grid-cols-2 gap-3" role="search" aria-label="Lọc thẻ">
        <Field label="Chủ đề">
          <select
            className={inputClass}
            value={topicId ?? ""}
            onChange={(event) => setFilter("topic_id", event.target.value)}
          >
            <option value="">Tất cả</option>
            {topics.data?.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name} ({topic.published_items})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Level">
          <select
            className={inputClass}
            value={level ?? ""}
            onChange={(event) => setFilter("level", event.target.value)}
          >
            <option value="">Tất cả</option>
            {LEVELS.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
      </div>

      {queue.isPending ? <Spinner /> : null}
      <ErrorNote error={queue.error} />
      {queue.data ? (
        <>
          <p className="text-muted">{summaryText(summarizeQueue(cards))}</p>
          {cards.length === 0 ? (
            <Card className="grid gap-3">
              <p>Không có thẻ nào cần ôn lúc này.</p>
              <LinkButton to="/" variant="secondary">
                Về trang hôm nay
              </LinkButton>
            </Card>
          ) : (
            <StudySession
              key={`${topicId ?? ""}:${level ?? ""}`}
              cards={cards}
              source="study"
              doneText="Xong lượt ôn"
            />
          )}
        </>
      ) : null}
    </div>
  );
}
