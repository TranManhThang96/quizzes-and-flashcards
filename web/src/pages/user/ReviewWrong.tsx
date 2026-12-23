import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";

export default function ReviewWrong() {
  const [visit] = useState(() => Date.now());
  const wrong = useQuery({
    queryKey: [...qk.wrong, visit],
    queryFn: () => userApi.wrong(30),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (wrong.isPending) return <Spinner />;
  if (wrong.isError) return <ErrorNote error={wrong.error} />;

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2 pb-1">
        <Link
          to="/"
          aria-label="Về hôm nay"
          className="grid h-11 w-11 place-content-center rounded-full text-muted"
        >
          <Icon name="arrowLeft" size={20} />
        </Link>
        <h1 className="font-display text-xl font-semibold">Ôn câu sai</h1>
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
      {wrong.data.length === 0 ? (
        <Card>Chưa có câu sai nào đến hạn. Câu sai xuất hiện lại từ ngày hôm sau.</Card>
      ) : (
        <StudySession
          cards={wrong.data}
          source="wrong_queue"
          doneText="Xong lượt ôn câu sai"
        />
      )}
    </div>
  );
}
