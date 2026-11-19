import { useTheme } from "../../hooks/useTheme";
import { Icon } from "./icon";

export function ThemeToggle() {
  const { resolved, setTheme } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={next === "dark" ? "Chuyển sang giao diện tối" : "Chuyển sang giao diện sáng"}
      className="grid h-11 w-11 place-content-center rounded-full text-muted hover:text-fg"
    >
      <Icon name={resolved === "dark" ? "sun" : "moon"} />
    </button>
  );
}
