import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useMe } from "../auth/useMe";
import { useLogout } from "../hooks/useLogout";
import { Button } from "../components/ui/button";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { Drawer } from "../components/ui/Drawer";
import { Icon } from "../components/ui/icon";
import { NAV_GROUPS } from "./admin/nav";
import { Topbar } from "./admin/Topbar";

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng quản trị" className="grid gap-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
            {group.label}
          </p>
          <div className="grid gap-0.5">
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `relative flex h-9 items-center gap-2 rounded-md px-2 text-[13px] ${
                    isActive
                      ? "bg-accent-soft font-medium text-fg before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5 before:rounded-full before:bg-accent"
                      : "text-muted hover:bg-surface-2 hover:text-fg"
                  }`
                }
              >
                <Icon name={item.icon} size={16} />
                {item.label}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter() {
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="grid gap-2 border-t border-line p-3">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-content-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">
          {(me.data?.username ?? "?").slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">{me.data?.username}</span>
        <ThemeToggle />
      </div>
      <Button size="sm" variant="secondary" onClick={() => logout.mutate()}>
        Đăng xuất
      </Button>
    </div>
  );
}

export default function AdminLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="admin min-h-dvh bg-bg text-fg">
      <div className="lg:grid lg:grid-cols-[240px_1fr]">
        <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface lg:flex">
          <div className="flex h-14 items-center gap-2 border-b border-line px-4">
            <span className="grid h-7 w-7 place-content-center rounded-md bg-accent text-[13px] font-bold text-on-accent">
              Q
            </span>
            <span className="text-sm font-semibold">
              Quizz <span className="font-normal text-muted">Console</span>
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <SidebarNav />
            <NavLink
              to="/"
              className="mt-4 flex h-9 items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-surface-2 hover:text-fg"
            >
              <Icon name="play" size={16} />
              Về khu học
            </NavLink>
          </div>
          <SidebarFooter />
        </aside>
        <div className="min-w-0">
          <Topbar onMenu={() => setMenuOpen(true)} />
          <main className="mx-auto w-full max-w-[1600px] px-4 py-4 lg:px-6 lg:py-6">
            <Outlet />
          </main>
        </div>
      </div>
      <Drawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Điều hướng"
        side="right"
        footer={<SidebarFooter />}
      >
        <SidebarNav onNavigate={() => setMenuOpen(false)} />
      </Drawer>
    </div>
  );
}
