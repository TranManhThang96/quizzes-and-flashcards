import { NavLink, Outlet } from "react-router-dom";
import { useMe } from "../auth/useMe";
import { useLogout } from "../hooks/useLogout";
import { Button, ErrorNote } from "./ui";

const USER_TABS = [
  { to: "/", label: "Hôm nay", end: true },
  { to: "/study", label: "Học", end: false },
  { to: "/review-wrong", label: "Câu sai", end: false },
  { to: "/exams", label: "Đề", end: false },
  { to: "/vocab", label: "Từ vựng", end: false },
  { to: "/stats", label: "Thống kê", end: false },
] as const;

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-14 flex-1 flex-col items-center justify-center px-1 text-xs ${
    isActive ? "font-semibold text-accent underline underline-offset-4" : "text-muted"
  }`;

export default function UserLayout() {
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-center justify-between px-4 pt-4">
        <span className="text-sm text-muted">{me.data?.username}</span>
        <div className="flex items-center gap-3">
          {me.data?.role === "admin" ? (
            <NavLink to="/admin" className="text-sm text-accent underline underline-offset-2">
              Quản trị
            </NavLink>
          ) : null}
          <Button variant="ghost" className="min-h-9 px-1" onClick={() => logout.mutate()}>
            Đăng xuất
          </Button>
        </div>
      </header>
      <ErrorNote error={logout.error} />
      <main className="flex-1 p-4 pb-24">
        <Outlet />
      </main>
      <nav
        aria-label="Điều hướng chính"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-xl">
          {USER_TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={tabClass}>
              {tab.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
