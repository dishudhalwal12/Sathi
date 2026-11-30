"use client";

import Link from "next/link";
import { WifiOff } from "lucide-react";

import { BrandMark } from "@/components/brand/Logo";
import { Pill } from "@/components/ui/Pill";
import { buttonStyles } from "@/components/ui/buttonStyles";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/** Static offline fallback served by the service worker when a navigation fails. */
export default function OfflinePage(): React.JSX.Element {
  const online = useOnlineStatus();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-6 py-12 text-center">
      <BrandMark className="size-12 rounded-2xl" />

      <Pill tone={online ? "live" : "wait"} dot className="mt-6">
        {online ? "Back online" : "No connection"}
      </Pill>

      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-ink">
        {online ? "You're back online" : "Aap offline hain"}
      </h1>
      <p className="devanagari mt-1 text-sm text-ink-muted">आप ऑफ़लाइन हैं</p>

      <p className="mt-4 text-sm leading-relaxed text-ink-muted">
        Saathi&apos;s shell is cached, so this page still opens. Booking, the queue and voice
        replies need a connection.
      </p>

      <div className="mt-8 flex w-full flex-col gap-2.5">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={buttonStyles({ size: "lg", className: "w-full" })}
        >
          {online ? "Reload Saathi" : "Try again"}
        </button>
        <Link
          href="/patient"
          className={buttonStyles({ variant: "outline", size: "lg", className: "w-full" })}
        >
          Go to the voice reception
        </Link>
      </div>

      <p className="mt-8 inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
        <WifiOff className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
        Nothing is lost — your SAATHI ID stays on this device.
      </p>
    </div>
  );
}
