import { Outlet } from "react-router-dom";
import { useTheme } from "../hooks/useTheme";
import { AppHeader } from "./app/AppHeader";
import { TabBar } from "./app/TabBar";

export default function UserLayout() {
  useTheme();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col bg-bg">
      <AppHeader />
      <main className="flex-1 px-4 pb-24 pt-2">
        <Outlet />
      </main>
      <TabBar />
    </div>
  );
}
