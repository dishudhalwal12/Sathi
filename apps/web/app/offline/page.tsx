"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Home, RotateCw, WifiOff } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/** Static offline fallback served by the service worker when a navigation fails. */
export default function OfflinePage(): React.JSX.Element {
  const online = useOnlineStatus();
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!online) setRetrying(false);
  }, [online]);

  useEffect(() => {
    if (!retrying) return;
    const timeout = window.setTimeout(() => setRetrying(false), 8000);
    return () => window.clearTimeout(timeout);
  }, [retrying]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center pt-10 text-center sm:pt-16">
      <div className="animate-float relative mb-6 grid size-24 place-items-center rounded-[2rem] border border-line bg-surface-1 shadow-[0_30px_80px_-40px_rgba(109,93,252,0.9)]">
        <WifiOff className="size-10 text-saathi-300" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute inset-0 -z-10 rounded-[2rem] bg-saathi-600/25 blur-2xl"
        />
      </div>

      <Badge tone="warning" dot>
        No connection
      </Badge>

      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
        Aap offline hain
        <span className="mt-1 block text-lg font-normal text-saathi-300">आप ऑफ़लाइन हैं</span>
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-muted">
        Saathi&apos;s shell is cached, so the app still opens — but new conversations need a
        connection. Reconnect and pick up right where you left off.
      </p>

      <div className="mt-8 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
        <Button
          onClick={() => {
            setRetrying(true);
            window.location.reload();
          }}
          loading={retrying}
          aria-label="Retry loading Saathi"
        >
          {retrying ? null : <RotateCw className="size-4" aria-hidden="true" />}
          {retrying ? "Reconnecting…" : "Try again"}
        </Button>
        <Link
          href="/"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface-2 px-5 text-sm font-medium text-ink transition-colors hover:border-saathi-500/60 hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
        >
          <Home className="size-4" aria-hidden="true" />
          Go to home
        </Link>
      </div>

      {retrying ? (
        <p className="mt-6 flex items-center gap-2 text-xs text-ink-subtle" role="status">
          <Spinner size="sm" />
          Waiting for a connection…
        </p>
      ) : null}
    </div>
  );
}
