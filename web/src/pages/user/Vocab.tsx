import { useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import type { VocabItem } from "../../api/types";
import { VocabSheet } from "../../components/app/VocabSheet";
import { SpeakButton } from "../../components/SpeakButton";
import { Button, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";
import { LEVELS } from "../../lib/levels";

const PAGE = 30;

export default function Vocab() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [topicId, setTopicId] = useState<number | undefined>();
  const [level, setLevel] = useState<(typeof LEVELS)[number] | undefined>();
  const [selected, setSelected] = useState<VocabItem | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const topics = useQuery({ queryKey: qk.topics, queryFn: userApi.topics });

  const vocab = useInfiniteQuery({
    queryKey: ["vocab", search, topicId, level],
    queryFn: ({ pageParam }) =>
      userApi.vocab({
        q: search || undefined,
        topic_id: topicId,
        level,
        limit: PAGE,
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      pages.length * PAGE < last.total ? pages.length * PAGE : undefined,
  });

  const typeSearch = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSearch(value.trim()), 300);
  };

  const items = vocab.data?.pages.flatMap((page) => page.items) ?? [];
  const total = vocab.data?.pages[0]?.total ?? 0;

  return (
    <div className="grid gap-3">
      <PageTitle>Từ vựng</PageTitle>

      <div className="sticky top-[68px] z-20 -mx-4 grid gap-2 bg-bg/95 px-4 py-2 backdrop-blur">
        <label className="relative block">
          <span className="sr-only">Tìm từ</span>
          <Icon
            name="search"
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => typeSearch(event.target.value)}
            placeholder="Tìm từ…"
            className="min-h-11 w-full rounded-full border border-line bg-surface pl-10 pr-3 text-fg"
          />
        </label>
        <div
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
          role="group"
          aria-label="Lọc chủ đề"
        >
          <Chip active={topicId === undefined} onClick={() => setTopicId(undefined)}>
            Mọi chủ đề
          </Chip>
          {topics.data?.map((topic) => (
            <Chip
              key={topic.id}
              active={topicId === topic.id}
              onClick={() => setTopicId(topic.id)}
            >
              {topic.name}
            </Chip>
          ))}
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Lọc level">
          <Chip active={level === undefined} onClick={() => setLevel(undefined)}>
            Mọi level
          </Chip>
          {LEVELS.map((value) => (
            <Chip key={value} active={level === value} onClick={() => setLevel(value)}>
              {value}
            </Chip>
          ))}
        </div>
      </div>

      {vocab.isPending ? <Spinner /> : null}
      <ErrorNote error={vocab.error} />
      {vocab.data ? (
        <p className="text-sm text-muted">
          {total} từ{search ? ` khớp "${search}"` : ""}
        </p>
      ) : null}

      {vocab.data && items.length === 0 ? (
        <p className="py-6 text-center text-muted">Chưa có từ nào khớp.</p>
      ) : null}

      <ul className="grid gap-2">
        {items.map((item) => {
          const content = item.content as Record<string, unknown>;
          const word = typeof content.word === "string" ? content.word : "";
          return (
            <li
              key={item.question_id}
              className="rounded-card border border-line bg-surface p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block font-display text-xl font-semibold">
                    {word}
                  </span>
                  <span className="block text-sm text-muted">
                    {typeof content.part_of_speech === "string"
                      ? content.part_of_speech
                      : ""}{" "}
                    {typeof content.ipa === "string" ? content.ipa : ""}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-sm">
                    {typeof content.meaning === "string" ? content.meaning : ""}
                  </span>
                </button>
                {word ? <SpeakButton text={word} /> : null}
              </div>
            </li>
          );
        })}
      </ul>

      {vocab.hasNextPage ? (
        <Button
          variant="secondary"
          disabled={vocab.isFetchingNextPage}
          onClick={() => void vocab.fetchNextPage()}
        >
          {vocab.isFetchingNextPage ? "Đang tải…" : "Tải thêm"}
        </Button>
      ) : null}

      <VocabSheet item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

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
