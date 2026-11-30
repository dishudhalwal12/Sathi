"use client";

import { useEffect, useState } from "react";

/**
 * Tracks `navigator.onLine` plus the `online`/`offline` window events.
 * Defaults to `true` so server-rendered markup never flashes an offline state.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const update = (): void => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return online;
}
