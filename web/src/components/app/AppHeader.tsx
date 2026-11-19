import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { useMe } from "../../auth/useMe";
import { useLogout } from "../../hooks/useLogout";
import { ErrorNote } from "../ui";
import { Icon } from "../ui/icon";
import { ThemeToggle } from "../ui/ThemeToggle";

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 11) return "Chào buổi sáng";
  if (hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

export function AppHeader() {
  const me = useMe();
  const logout = useLogout();
  const location = useLocation();
  const stats = useQuery({
    queryKey: qk.stats,
    queryFn: userApi.stats,
    staleTime: 60_000,
  });
  // The study screen owns the full viewport; the header would only crowd it.
  if (location.pathname === "/study") return null;

  const now = new Date();
  const date = now.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <header className="sticky top-0 z-30 bg-bg/95 px-4 pb-2 pt-4 backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs capitalize text-muted">{date}</p>
          <h1 className="truncate font-display text-xl font-semibold">
            {greeting(now)}
          </h1>
        </div>
        <div className="flex items-center gap-1">
          {stats.data ? (
            <span
              className="inline-flex min-h-9 items-center gap-1 rounded-full bg-warn-soft px-2.5 text-sm font-medium text-warn"
              title="Chuỗi ngày học liên tiếp"
            >
              <Icon name="flame" size={16} />
              {stats.data.streak_days}
            </span>
          ) : null}
          <ThemeToggle />
          <details className="relative">
            <summary
              className="grid h-11 w-11 cursor-pointer list-none place-content-center rounded-full text-sm font-medium text-muted [&::-webkit-details-marker]:hidden"
              aria-label="Tài khoản"
            >
              {me.data?.username.slice(0, 2).toUpperCase() ?? "?"}
            </summary>
            <div className="absolute right-0 z-40 mt-1 grid w-52 gap-1 rounded-2xl border border-line bg-surface p-2 shadow-lg">
              <p className="truncate px-2 py-1 text-sm font-medium">
                {me.data?.username}
              </p>
              {me.data?.role === "admin" ? (
                <Link
                  to="/admin"
                  className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-accent"
                >
                  <Icon name="settings" size={16} />
                  Quản trị
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-left text-sm text-danger disabled:opacity-50"
              >
                <Icon name="arrowLeft" size={16} />
                Đăng xuất
              </button>
            </div>
          </details>
        </div>
      </div>
      <ErrorNote error={logout.error} />
    </header>
  );
}
