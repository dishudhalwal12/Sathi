"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/** Slim banner that appears under the header when the device loses network. */
export function OfflineBanner(): React.JSX.Element | null {
  const online = useOnlineStatus();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted || online) return null;

  return (
    <div role="status" aria-live="polite" className="animate-fade border-b border-amber-500/25 bg-amber-500/10">
      <p className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2 text-xs font-medium text-amber-300 light:text-amber-700">
        <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
        You&apos;re offline — the cached app keeps working. Saathi will reconnect automatically.
      </p>
    </div>
  );
}
