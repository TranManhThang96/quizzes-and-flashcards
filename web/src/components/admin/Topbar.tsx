import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { adminApi } from "../../api/endpoints";
import { useMe } from "../../auth/useMe";
import { Icon } from "../ui/icon";
import { Badge } from "../ui/badge";
import { CommandPalette } from "./CommandPalette";
import { PATH_LABELS } from "./nav";

/** Longest configured prefix wins, so /admin/questions/12 reads "Câu hỏi". */
function breadcrumb(pathname: string): string {
  const candidates = Object.keys(PATH_LABELS)
    .filter((path) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length);
  return candidates.length > 0 ? PATH_LABELS[candidates[0]!]! : "Quản trị";
}

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const location = useLocation();
  const me = useMe();
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: adminApi.overview });
  const drafts = overview.data?.drafts ?? 0;

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:px-6">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Mở điều hướng"
        className="grid h-8 w-8 place-content-center rounded-md border border-line text-muted lg:hidden"
      >
        <Icon name="layers" size={16} />
      </button>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[13px]">
        <span className="text-muted">Quản trị</span>
        <Icon name="chevron" size={12} className="text-muted" />
        <span className="truncate font-medium">{breadcrumb(location.pathname)}</span>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <CommandPalette />
        <Link
          to="/admin/drafts"
          className="hidden items-center gap-1 rounded-md px-2 py-1 text-[12px] text-muted hover:bg-surface-2 sm:flex"
        >
          Nháp
          <Badge tone={drafts > 0 ? "warn" : "muted"}>{drafts}</Badge>
        </Link>
        <span
          className="grid h-8 w-8 place-content-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent"
          title={me.data?.username}
        >
          {(me.data?.username ?? "?").slice(0, 1).toUpperCase()}
        </span>
      </div>
    </header>
  );
}
