import { useQuery } from "@tanstack/react-query";
import { NavLink } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { Icon, type IconName } from "../ui/icon";

export const TAB_ITEMS: readonly {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}[] = [
  { to: "/", label: "Hôm nay", icon: "home", end: true },
  { to: "/study", label: "Ôn", icon: "play" },
  { to: "/exams", label: "Đề", icon: "target" },
  { to: "/vocab", label: "Từ vựng", icon: "book" },
  { to: "/insights", label: "Kiến thức", icon: "chart" },
];

export function TabBar() {
  const wrong = useQuery({
    queryKey: qk.wrong,
    queryFn: () => userApi.wrong(30),
    staleTime: 60_000,
  });

  return (
    <nav
      aria-label="Điều hướng chính"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex w-full max-w-[520px]">
        {TAB_ITEMS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${
                isActive ? "font-semibold text-accent" : "text-muted"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative">
                  <Icon name={tab.icon} size={22} />
                  {tab.to === "/study" && (wrong.data?.length ?? 0) > 0 ? (
                    <span className="absolute -right-2 -top-1 grid h-4 min-w-4 place-content-center rounded-full bg-danger px-1 text-[10px] font-semibold text-on-danger">
                      {wrong.data!.length}
                    </span>
                  ) : null}
                </span>
                {tab.label}
                {isActive ? (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-accent" />
                ) : null}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
