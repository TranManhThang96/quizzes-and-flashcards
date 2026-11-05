import { NavLink, Outlet } from "react-router-dom";
import { useMe } from "../auth/useMe";
import { useLogout } from "../hooks/useLogout";
import { Button, ErrorNote } from "./ui";

const ADMIN_LINKS = [
  { to: "/admin", label: "Tổng quan", end: true },
  { to: "/admin/sources", label: "Nguồn & sinh", end: false },
  { to: "/admin/drafts", label: "Duyệt nháp", end: false },
  { to: "/admin/items", label: "Item", end: false },
  { to: "/admin/topics", label: "Chủ đề", end: false },
  { to: "/admin/exams", label: "Đề kiểm tra", end: false },
  { to: "/admin/users", label: "Tài khoản", end: false },
] as const;

const sideClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-xl px-3 py-2 ${isActive ? "bg-accent-soft font-semibold text-fg" : "text-muted"}`;

export default function AdminLayout() {
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_1fr]">
      <aside className="border-b border-line bg-surface p-4 md:border-r md:border-b-0">
        <p className="font-display text-xl font-semibold">Quản trị</p>
        <p className="mb-4 text-sm text-muted">{me.data?.username}</p>
        <nav aria-label="Điều hướng quản trị" className="flex flex-wrap gap-1 md:grid">
          {ADMIN_LINKS.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.end} className={sideClass}>
              {link.label}
            </NavLink>
          ))}
          <NavLink to="/" className={sideClass}>
            ← Khu học
          </NavLink>
        </nav>
        <Button variant="secondary" className="mt-4" onClick={() => logout.mutate()}>
          Đăng xuất
        </Button>
        <ErrorNote error={logout.error} />
      </aside>
      <main className="min-w-0 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
