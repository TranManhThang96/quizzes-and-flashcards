import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { filterCommands, type Command } from "../../lib/command";
import { Modal } from "../ui/Modal";
import { Icon } from "../ui/icon";

function groupOf(commands: Command[]): [string, Command[]][] {
  const groups = new Map<string, Command[]>();
  for (const command of commands) {
    const list = groups.get(command.group) ?? [];
    list.push(command);
    groups.set(command.group, list);
  }
  return [...groups.entries()];
}

export function CommandPalette() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const base = useMemo<Command[]>(
    () => [
      { id: "go-admin", label: "Tổng quan quản trị", group: "Điều hướng", icon: "home", run: () => navigate("/admin") },
      { id: "go-sources", label: "Nguồn & sinh nội dung", group: "Điều hướng", icon: "layers", run: () => navigate("/admin/sources") },
      { id: "go-drafts", label: "Duyệt nháp", group: "Điều hướng", icon: "check", run: () => navigate("/admin/drafts") },
      { id: "go-questions", label: "Câu hỏi", group: "Điều hướng", icon: "file", run: () => navigate("/admin/questions") },
      { id: "go-concepts", label: "Khái niệm", group: "Điều hướng", icon: "book", run: () => navigate("/admin/concepts") },
      { id: "go-topics", label: "Chủ đề", group: "Điều hướng", icon: "book", run: () => navigate("/admin/topics") },
      { id: "go-exams", label: "Đề kiểm tra", group: "Điều hướng", icon: "target", run: () => navigate("/admin/exams") },
      { id: "go-users", label: "Tài khoản", group: "Điều hướng", icon: "users", run: () => navigate("/admin/users") },
      { id: "go-study", label: "Về khu học", group: "Điều hướng", icon: "play", run: () => navigate("/") },
      {
        id: "new-source",
        label: "Tạo nguồn mới",
        group: "Hành động",
        icon: "plus",
        run: () => {
          navigate("/admin/sources");
          window.dispatchEvent(new Event("admin:new-source"));
        },
      },
    ],
    [navigate],
  );

  const matches = filterCommands(base, query);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const run = (command: Command) => {
    setOpen(false);
    command.run();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-[12px] text-muted md:flex"
        aria-label="Mở bảng lệnh"
      >
        <Icon name="search" size={14} />
        Tìm lệnh
        <kbd className="rounded border border-line px-1 font-mono text-[10px]">⌘K</kbd>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Bảng lệnh">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => Math.min(matches.length - 1, index + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && matches[active]) {
              event.preventDefault();
              run(matches[active]);
            }
          }}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={matches[active] ? `command-${matches[active].id}` : undefined}
          aria-label="Tìm lệnh"
          placeholder="Gõ để tìm lệnh…"
          className="h-10 w-full rounded-md border border-line bg-surface px-3 text-[13px]"
        />
        <div id="command-list" role="listbox" className="mt-2 grid gap-3">
          {matches.length === 0 ? <p className="px-2 py-6 text-center text-[13px] text-muted">Không có lệnh phù hợp.</p> : null}
          {groupOf(matches).map(([group, commands]) => (
            <div key={group}>
              <p className="px-1 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{group}</p>
              {commands.map((command) => {
                const index = matches.indexOf(command);
                return (
                  <button
                    key={command.id}
                    id={`command-${command.id}`}
                    role="option"
                    aria-selected={index === active}
                    type="button"
                    onMouseEnter={() => setActive(index)}
                    onClick={() => run(command)}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] ${
                      index === active ? "bg-accent-soft" : ""
                    }`}
                  >
                    {command.icon ? <Icon name={command.icon} size={16} /> : null}
                    <span className="flex-1">{command.label}</span>
                    {command.hint ? <span className="text-[11px] text-muted">{command.hint}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
