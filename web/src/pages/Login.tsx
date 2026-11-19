import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ApiError, messageFor } from "../api/errors";
import { authApi, qk } from "../api/endpoints";
import { useMe } from "../auth/useMe";
import { useTheme } from "../hooks/useTheme";
import { Button, Card, Field, inputClass } from "../components/ui";

export default function Login() {
  useTheme();
  const me = useMe();
  const client = useQueryClient();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const login = useMutation({
    mutationFn: () => authApi.login(username, password),
    // Setting `me` is enough: the redirect below sends the user back to `from`.
    onSuccess: (user) => client.setQueryData(qk.me, user),
  });

  if (me.data) return <Navigate to={from} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate();
  };

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[440px] content-center gap-6 px-6 py-10">
      <div className="grid justify-items-center gap-2 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-3xl bg-accent font-display text-3xl font-semibold text-on-accent">
          Q
        </span>
        <h1 className="font-display text-3xl font-semibold">
          Quizzes &amp; Flashcards
        </h1>
        <p className="text-muted">Ôn tập mỗi ngày, nhớ lâu hơn.</p>
      </div>

      <Card className="grid gap-4">
        <form onSubmit={submit} className="grid gap-4" aria-label="Đăng nhập">
          <Field label="Tên đăng nhập">
            <input
              className={inputClass}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              required
            />
          </Field>

          <div className="grid gap-1 text-sm">
            <label htmlFor="login-password" className="font-medium">
              Mật khẩu
            </label>
            <div className="relative">
              <input
                id="login-password"
                className={`${inputClass} pr-16`}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                aria-pressed={showPassword}
                className="absolute right-1 top-1/2 min-h-9 -translate-y-1/2 rounded-lg px-3 text-sm text-accent"
              >
                {showPassword ? "Ẩn" : "Hiện"}
              </button>
            </div>
          </div>

          {login.error ? (
            <p role="alert" className="rounded-xl border border-danger p-3 text-danger">
              {login.error instanceof ApiError && login.error.kind === "unauthorized"
                ? "Sai tên đăng nhập hoặc mật khẩu."
                : messageFor(login.error)}
            </p>
          ) : null}

          <Button type="submit" disabled={login.isPending}>
            {login.isPending ? "Đang đăng nhập…" : "Đăng nhập"}
          </Button>
        </form>
      </Card>
    </main>
  );
}
