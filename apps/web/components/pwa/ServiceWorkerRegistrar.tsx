"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";

import { Button } from "@/components/ui/Button";

/**
 * Registers /sw.js in production only and surfaces a "new version available"
 * chip when a waiting service worker is detected.
 */
export function ServiceWorkerRegistrar(): React.JSX.Element | null {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const waitingRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV !== "production") {
      // A production SW cached by a previous build would fight the dev server.
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) =>
          Promise.all(
            registrations.map((registration) => registration.unregister().catch(() => false)),
          ),
        )
        .catch(() => undefined);
      return;
    }

    let cancelled = false;
    const onControllerChange = (): void => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const watchForUpdate = (registration: ServiceWorkerRegistration): void => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        waitingRef.current = registration.waiting;
        setUpdateReady(true);
      }
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            waitingRef.current = installing;
            setUpdateReady(true);
          }
        });
      });
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (cancelled) return;
        watchForUpdate(registration);
        void registration.update().catch(() => undefined);
      })
      .catch((error: unknown) => {
        // Registration failures must never break the UI.
        console.warn("Saathi: service worker registration failed", error);
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingRef.current;
    if (!waiting) {
      window.location.reload();
      return;
    }
    reloadingRef.current = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
  }, []);

  if (!updateReady || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-rise fixed inset-x-0 top-[4.6rem] z-50 mx-auto flex w-[min(92vw,27rem)] items-center gap-3 rounded-2xl border border-saathi-500/40 bg-surface-1/95 p-3 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)] backdrop-blur-xl"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-saathi-500/15 text-saathi-300">
        <RefreshCw className="size-4" aria-hidden="true" />
      </span>
      <p className="flex-1 text-xs leading-relaxed text-ink-muted">
        A new version of Saathi is ready.
      </p>
      <Button size="sm" onClick={applyUpdate}>
        Refresh
      </Button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
