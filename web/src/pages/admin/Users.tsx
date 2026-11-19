import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminUser } from "../../api/types";
import { parseCount } from "../../lib/numbers";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input, Select, Switch } from "../../components/ui/field";
import { Drawer } from "../../components/ui/Drawer";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";
import { ErrorNote } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { PageHeader } from "../../components/admin/PageHeader";
import { Toolbar } from "../../components/admin/Toolbar";

function CreateUserDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const create = useMutation({
    mutationFn: () => adminApi.createUser({ username: username.trim(), password, role }),
    onSuccess: (user) => {
      toast.show(`Đã tạo tài khoản ${user.username}`);
      setUsername("");
      setPassword("");
      setRole("user");
      void client.invalidateQueries({ queryKey: qk.admin.users });
      onClose();
    },
  });
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Tạo tài khoản"
      side="right"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={onClose}>
            Huỷ
          </Button>
          <Button size="sm" disabled={!username.trim() || password.length < 8} loading={create.isPending} onClick={() => create.mutate()}>
            Tạo tài khoản
          </Button>
        </div>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tên đăng nhập</span>
          <Input value={username} onChange={(event) => setUsername(event.target.value)} hint="3-64 ký tự a-z 0-9 _ . -" />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mật khẩu</span>
          <Input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} hint="8-128 ký tự" />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Vai trò</span>
          <Select value={role} onChange={(event) => setRole(event.target.value as "user" | "admin")}>
            <option value="user">user</option>
            <option value="admin">admin</option>
          </Select>
        </label>
        <ErrorNote error={create.error} />
      </div>
    </Drawer>
  );
}

function EditUserDrawer({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [role, setRole] = useState<"user" | "admin">("user");
  const [limit, setLimit] = useState("10");
  const [password, setPassword] = useState("");
  const [active, setActive] = useState(true);
  const [loadedId, setLoadedId] = useState<number | null>(null);

  if (user && loadedId !== user.id) {
    setLoadedId(user.id);
    setRole(user.role === "admin" ? "admin" : "user");
    setLimit(String(user.daily_new_limit));
    setActive(user.is_active);
    setPassword("");
  }

  const patch = useMutation({
    mutationFn: (body: Parameters<typeof adminApi.patchUser>[1]) => adminApi.patchUser(user!.id, body),
    onSuccess: () => {
      toast.show("Đã lưu tài khoản");
      setPassword("");
      void client.invalidateQueries({ queryKey: qk.admin.users });
    },
  });

  const parsedLimit = parseCount(limit, 200);
  const dirty =
    user !== null &&
    (role !== user.role ||
      parsedLimit !== user.daily_new_limit ||
      password.length > 0 ||
      active !== user.is_active);

  const save = () => {
    if (!user || parsedLimit === null) return;
    patch.mutate({
      role,
      daily_new_limit: parsedLimit,
      ...(password ? { password } : {}),
      is_active: active,
    });
  };

  const toggleActive = async (next: boolean) => {
    if (next) {
      setActive(true);
      return;
    }
    const ok = await confirm({
      title: `Khoá tài khoản “${user?.username}”?`,
      body: "Mọi phiên đăng nhập hiện tại sẽ bị thu hồi ngay.",
      confirmLabel: "Khoá tài khoản",
      tone: "danger",
    });
    if (ok) setActive(false);
  };

  return (
    <Drawer
      open={user !== null}
      onClose={onClose}
      title={user ? `Tài khoản ${user.username}` : "Tài khoản"}
      side="right"
      footer={
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-[13px]">
            <Switch checked={active} onChange={toggleActive} label="Tài khoản hoạt động" />
            {active ? "Hoạt động" : "Đã khoá"}
          </label>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onClose}>
              Đóng
            </Button>
            <Button size="sm" disabled={!dirty || parsedLimit === null} loading={patch.isPending} onClick={save}>
              Lưu
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tên đăng nhập</span>
          <Input value={user?.username ?? ""} disabled />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Vai trò</span>
          <Select value={role} onChange={(event) => setRole(event.target.value as "user" | "admin")}>
            <option value="user">user</option>
            <option value="admin">admin</option>
          </Select>
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Thẻ mới mỗi ngày</span>
          <Input
            inputMode="numeric"
            value={limit}
            invalid={parsedLimit === null}
            onChange={(event) => setLimit(event.target.value)}
            hint="Số nguyên 0-200"
          />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mật khẩu mới</span>
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            hint="Để trống nếu không đổi; đổi mật khẩu thu hồi mọi phiên."
          />
        </label>
        <ErrorNote error={patch.error} />
      </div>
    </Drawer>
  );
}

export default function Users() {
  const users = useQuery({ queryKey: qk.admin.users, queryFn: adminApi.users });
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);

  const needle = search.trim().toLowerCase();
  const rows = (users.data ?? []).filter((user) => !needle || user.username.toLowerCase().includes(needle));

  const columns: Column<AdminUser>[] = [
    { key: "username", header: "Tên", sortValue: (user) => user.username, render: (user) => <span className="font-medium">{user.username}</span> },
    {
      key: "role",
      header: "Vai trò",
      width: "110px",
      render: (user) => <Badge tone={user.role === "admin" ? "accent" : "muted"}>{user.role}</Badge>,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "130px",
      render: (user) => <Badge tone={user.is_active ? "ok" : "danger"}>{user.is_active ? "Hoạt động" : "Đã khoá"}</Badge>,
    },
    {
      key: "limit",
      header: "Thẻ mới/ngày",
      width: "120px",
      align: "right",
      sortValue: (user) => user.daily_new_limit,
      render: (user) => <span className="tabular-nums">{user.daily_new_limit}</span>,
    },
    {
      key: "actions",
      header: "",
      width: "90px",
      render: (user) => (
        <div onClick={(event) => event.stopPropagation()}>
          <Button size="sm" variant="secondary" onClick={() => setEditing(user)}>
            Sửa
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Tài khoản"
        description="Quản lý vai trò, giới hạn thẻ mới và phiên đăng nhập."
        action={
          <Button size="sm" icon={<span aria-hidden>+</span>} onClick={() => setCreating(true)}>
            Tạo tài khoản
          </Button>
        }
      />
      <Toolbar search={search} onSearch={setSearch} placeholder="Tìm tài khoản…" />
      <ErrorNote error={users.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={users.isPending}
        onRowClick={setEditing}
        empty={<EmptyState title="Chưa có tài khoản" body="Tạo tài khoản đầu tiên trong drawer." />}
      />
      <CreateUserDrawer open={creating} onClose={() => setCreating(false)} />
      <EditUserDrawer user={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
