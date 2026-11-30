import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound(): React.JSX.Element {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center pt-12 text-center">
      <div className="grid size-20 place-items-center rounded-[1.75rem] border border-line bg-surface-1 shadow-[0_30px_80px_-40px_rgba(109,93,252,0.9)]">
        <Compass className="size-9 text-saathi-300" aria-hidden="true" />
      </div>
      <p className="mt-6 font-mono text-xs uppercase tracking-[0.3em] text-ink-subtle">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
        Yeh raasta band hai
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        This page doesn&apos;t exist. Let&apos;s get you back to Saathi.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 items-center gap-2 rounded-2xl bg-gradient-to-br from-saathi-500 to-saathi-700 px-5 text-sm font-medium text-white shadow-[0_10px_30px_-14px_rgba(109,93,252,0.9)] transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
      >
        Go home
      </Link>
    </div>
  );
}
