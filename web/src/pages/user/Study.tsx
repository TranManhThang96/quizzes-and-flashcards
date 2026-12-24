import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, NavLink, useSearchParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, LinkButton, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";
import { LEVELS } from "../../lib/levels";
import { orderForDisplay, summarizeQueue, summaryText } from "../../lib/queue";

const BATCH = 30;

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 shrink-0 rounded-full px-3 text-sm ${
        active
          ? "bg-accent font-semibold text-on-accent"
          : "border border-line bg-surface text-fg"
      }`}
    >
      {children}
    </button>
  );
}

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
    <div className="grid gap-3">
      <div className="sticky top-0 z-20 -mx-4 flex items-center gap-2 bg-bg/95 px-4 pb-2 pt-4 backdrop-blur">
        <Link
          to="/"
          aria-label="Về hôm nay"
          className="grid h-11 w-11 place-content-center rounded-full text-muted"
        >
          <Icon name="arrowLeft" size={20} />
        </Link>
        <h1 className="font-display text-xl font-semibold">Ôn tập</h1>
        <span className="ml-auto inline-flex rounded-full border border-line bg-surface p-0.5 text-sm">
          <NavLink
            to="/study"
            end
            className={({ isActive }) =>
              `grid min-h-9 place-content-center rounded-full px-3 ${
                isActive ? "bg-accent-soft font-semibold text-accent" : "text-muted"
              }`
            }
          >
            Tất cả
          </NavLink>
          <NavLink
            to="/review-wrong"
            className={({ isActive }) =>
              `grid min-h-9 place-content-center rounded-full px-3 ${
                isActive ? "bg-accent-soft font-semibold text-accent" : "text-muted"
              }`
            }
          >
            Câu sai
          </NavLink>
        </span>
      </div>

      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="group"
        aria-label="Lọc chủ đề"
      >
        <Chip active={!topicId} onClick={() => setFilter("topic_id", "")}>
          Mọi chủ đề
        </Chip>
        {topics.data?.map((topic) => (
          <Chip
            key={topic.id}
            active={topicId === topic.id}
            onClick={() => setFilter("topic_id", String(topic.id))}
          >
            {topic.name} ({topic.published_questions})
          </Chip>
        ))}
      </div>

      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="group"
        aria-label="Lọc level"
      >
        <Chip active={!level} onClick={() => setFilter("level", "")}>
          Mọi level
        </Chip>
        {LEVELS.map((value) => (
          <Chip
            key={value}
            active={level === value}
            onClick={() => setFilter("level", value)}
          >
            {value}
          </Chip>
        ))}
      </div>

      {queue.isPending ? <Spinner /> : null}
      <ErrorNote error={queue.error} />
      {queue.data && cards.length > 0 ? (
        <p className="text-sm text-muted">{summaryText(summarizeQueue(cards))}</p>
      ) : null}
      {queue.data ? (
        cards.length === 0 ? (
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
        )
      ) : null}
    </div>
  );
}
