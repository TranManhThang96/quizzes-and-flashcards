import type { ReactNode } from "react";
import { messageFor } from "../api/errors";

export { Button, LinkButton } from "./ui/button";
export { Field, Input, Select, Switch, Textarea, inputClass } from "./ui/field";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-card border border-line bg-surface p-4 ${className}`}>
      {children}
    </section>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="font-display text-2xl font-semibold">{children}</h1>;
}

export function Spinner({ label = "Đang tải…" }: { label?: string }) {
  return (
    <p role="status" className="py-8 text-center text-muted">
      {label}
    </p>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-xl border border-danger p-3 text-danger">
      {messageFor(error)}
    </p>
  );
}
