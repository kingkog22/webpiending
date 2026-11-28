import type { InputHTMLAttributes, ReactNode } from "react";
import { Link } from "@tanstack/react-router";

/** Shared shell for account screens — reuses panel/bg-dots styles. */
export function AuthCard({
  title,
  subtitle,
  showHomeBack = false,
  children,
}: {
  title: string;
  subtitle?: string;
  showHomeBack?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-dots px-6 py-16">
      {showHomeBack && (
        <Link
          to="/"
          aria-label="메인 화면으로"
          className="fixed right-4 top-4 z-30 rounded-full border-2 border-border bg-card px-4 py-2 text-sm shadow-soft transition hover:bg-secondary sm:right-6 sm:top-6"
        >
          ← 메인 화면으로
        </Link>
      )}
      <div className="panel w-full max-w-md p-8">
        <Link to="/" className="mb-2 block text-center text-4xl" aria-label="처음 화면으로">🍀</Link>
        <h1 className="text-center font-display text-3xl text-clover">{title}</h1>
        {subtitle && <p className="mt-1 text-center text-sm text-muted-foreground">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, error, right, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null | undefined; right?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-display text-sm">{label}</span>
      <span className="flex items-center gap-2 rounded-2xl border-2 border-border bg-muted px-4 focus-within:border-primary">
        <input {...p} className="min-w-0 flex-1 bg-transparent py-3 outline-none" />
        {right}
      </span>
      {error && <span className="mt-1 block text-xs text-destructive">{error}</span>}
    </label>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl bg-butter/70 px-4 py-3 text-sm" role="status">{children}</p>;
}
