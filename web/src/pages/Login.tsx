import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ApiError, messageFor } from "../api/errors";
import { authApi, qk } from "../api/endpoints";
import { useMe } from "../auth/useMe";
import { Button, Field, inputClass } from "../components/ui";

export default function Login() {
  const me = useMe();
  const client = useQueryClient();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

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
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-6 p-6">
      <h1 className="font-display text-3xl font-semibold">Quizzes and Flashcards</h1>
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
        <Field label="Mật khẩu">
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </Field>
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
    </main>
  );
}
