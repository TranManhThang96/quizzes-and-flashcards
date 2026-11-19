import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

const base =
  "w-full rounded-[var(--radius-field,0.75rem)] border border-line bg-surface px-3 py-2 text-fg placeholder:text-muted disabled:opacity-50";

export const inputClass = `min-h-11 ${base}`;

function describedBy(id: string | undefined, hint: string | undefined, error: string | undefined): string | undefined {
  const ids = [id && hint ? `${id}-hint` : null, id && error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function Field({
  label,
  hint,
  error,
  id,
  htmlFor,
  className = "",
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  id?: string;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`grid gap-1 text-sm ${className}`} htmlFor={htmlFor}>
      <span className="font-medium">{label}</span>
      {children}
      {hint ? (
        <span id={id ? `${id}-hint` : undefined} className="text-xs text-muted">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={id ? `${id}-error` : undefined} role="alert" className="text-xs text-danger">
          {error}
        </span>
      ) : null}
    </label>
  );
}

type Common = { invalid?: boolean; id?: string; hint?: string };

function Hint({ id, hint, invalid }: { id?: string; hint?: string; invalid: boolean }) {
  if (!hint) return null;
  return (
    <span
      id={id ? `${id}-hint` : undefined}
      role={invalid ? "alert" : undefined}
      className={`text-xs ${invalid ? "text-danger" : "text-muted"}`}
    >
      {hint}
    </span>
  );
}

export function Input({
  invalid = false,
  id,
  hint,
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & Common) {
  return (
    <>
      <input
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(id, hint, invalid ? "x" : undefined)}
        className={`${inputClass} ${invalid ? "border-danger" : ""} ${className}`}
        {...props}
      />
      <Hint id={id} hint={hint} invalid={invalid} />
    </>
  );
}

export function Select({
  invalid = false,
  id,
  hint,
  className = "",
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & Common) {
  return (
    <>
      <select
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(id, hint, invalid ? "x" : undefined)}
        className={`${inputClass} ${invalid ? "border-danger" : ""} ${className}`}
        {...props}
      >
        {children}
      </select>
      <Hint id={id} hint={hint} invalid={invalid} />
    </>
  );
}

export function Textarea({
  invalid = false,
  id,
  hint,
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & Common) {
  return (
    <>
      <textarea
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(id, hint, invalid ? "x" : undefined)}
        className={`${base} min-h-24 ${invalid ? "border-danger" : ""} ${className}`}
        {...props}
      />
      <Hint id={id} hint={hint} invalid={invalid} />
    </>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-line p-0.5 transition-colors ${
        checked ? "bg-accent" : "bg-surface-2"
      }`}
    >
      <span
        className={`h-4 w-4 rounded-full bg-surface shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}
