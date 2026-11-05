import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminUser } from "../../api/types";
import { parseCount } from "../../lib/numbers";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  PageTitle,
  Spinner,
  inputClass,
} from "../../components/ui";

function UserRow({ user }: { user: AdminUser }) {
  const client = useQueryClient();
  const [password, setPassword] = useState("");
  const [limit, setLimit] = useState(String(user.daily_new_limit));
  const parsedLimit = parseCount(limit, 200);
  const patch = useMutation({
    mutationFn: (body: Parameters<typeof adminApi.patchUser>[1]) =>
      adminApi.patchUser(user.id, body),
    onSuccess: () => {
      setPassword("");
      void client.invalidateQueries({ queryKey: qk.admin.users });
    },
  });
  return (
    <tr className="border-t border-line align-top">
      <td className="p-2 font-medium">{user.username}</td>
      <td className="p-2">{user.role}</td>
      <td className="p-2">{user.is_active ? "Hoạt động" : "Đã khóa"}</td>
      <td className="p-2">
        <div className="flex gap-1">
          <input
            aria-label={`Số thẻ mới mỗi ngày của ${user.username}`}
            aria-invalid={parsedLimit === null}
            className={`${inputClass} w-20`}
            inputMode="numeric"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={parsedLimit === null}
            onClick={() => parsedLimit !== null && patch.mutate({ daily_new_limit: parsedLimit })}
          >
            Lưu
          </Button>
        </div>
        {parsedLimit === null ? (
          <p className="text-xs text-danger">Số nguyên 0-200.</p>
        ) : null}
      </td>
      <td className="p-2">
        <div className="flex gap-1">
          <input
            aria-label={`Mật khẩu mới của ${user.username}`}
            className={inputClass}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu mới (8-128)"
          />
          <Button
            variant="secondary"
            disabled={password.length < 8}
            onClick={() => patch.mutate({ password })}
          >
            Đặt
          </Button>
        </div>
      </td>
      <td className="p-2">
        <Button
          variant={user.is_active ? "danger" : "primary"}
          onClick={() => patch.mutate({ is_active: !user.is_active })}
        >
          {user.is_active ? "Khóa" : "Mở khóa"}
        </Button>
        <ErrorNote error={patch.error} />
      </td>
    </tr>
  );
}

export default function Users() {
  const client = useQueryClient();
  const users = useQuery({ queryKey: qk.admin.users, queryFn: adminApi.users });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const create = useMutation({
    mutationFn: () => adminApi.createUser({ username, password, role }),
    onSuccess: () => {
      setUsername("");
      setPassword("");
      void client.invalidateQueries({ queryKey: qk.admin.users });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <div className="grid gap-6">
      <PageTitle>Tài khoản</PageTitle>
      <Card>
        <form
          onSubmit={submit}
          className="grid gap-3 md:grid-cols-4 md:items-end"
          aria-label="Tạo tài khoản"
        >
          <Field label="Tên đăng nhập" hint="3-64 ký tự a-z 0-9 _ . -">
            <input
              className={inputClass}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </Field>
          <Field label="Mật khẩu" hint="8-128 ký tự">
            <input
              className={inputClass}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="Vai trò">
            <select
              className={inputClass}
              value={role}
              onChange={(e) => setRole(e.target.value as "user" | "admin")}
            >
              <option value="user">user</option>
              <option value="admin">admin</option>
            </select>
          </Field>
          <Button type="submit" disabled={create.isPending}>
            Tạo
          </Button>
        </form>
        <ErrorNote error={create.error} />
      </Card>
      {users.isPending ? <Spinner /> : null}
      <ErrorNote error={users.error} />
      {users.data ? (
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="p-2">Tên</th>
                <th className="p-2">Vai trò</th>
                <th className="p-2">Trạng thái</th>
                <th className="p-2">Thẻ mới/ngày</th>
                <th className="p-2">Đổi mật khẩu</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {users.data.map((user) => (
                <UserRow key={user.id} user={user} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
