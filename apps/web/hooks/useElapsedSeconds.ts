"use client";

import { useEffect, useState } from "react";

/** One-second tick used by the "now serving" timer. */
export function useElapsedSeconds(startIso?: string | null): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!startIso) {
      setSeconds(0);
      return;
    }

    const started = new Date(startIso).getTime();
    if (Number.isNaN(started)) {
      setSeconds(0);
      return;
    }

    const update = (): void => setSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [startIso]);

  return seconds;
}
