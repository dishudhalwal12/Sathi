"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";

import { Button } from "@/components/ui/Button";

/**
 * Registers /sw.js in production only and surfaces a "new version" chip when a
 * waiting service worker is detected. Registration failures never break the UI.
 */
const RELOAD_GUARD_KEY = "saathi.sw.reload.guard";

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
      // A first-install `clients.claim()` also fires controllerchange. Guard the
      // reload per tab so a flapping/updated worker can never reload-loop the UI.
      try {
        if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === "1") return;
        window.sessionStorage.setItem(RELOAD_GUARD_KEY, "1");
      } catch {
        /* storage can be unavailable in private modes */
      }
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
        console.warn("Saathi: service worker registration failed", error);
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    try {
      window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
    } catch {
      /* storage can be unavailable in private modes */
    }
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
      className="animate-rise fixed inset-x-0 top-[4.75rem] z-50 mx-auto flex w-[min(92vw,27rem)] items-center gap-3 rounded-xl border border-line bg-paper p-3 shadow-lift"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface text-ink">
        <RefreshCw className="size-4" strokeWidth={1.6} aria-hidden="true" />
      </span>
      <p className="flex-1 text-xs leading-relaxed text-ink-secondary">
        A new version of Saathi is ready.
      </p>
      <Button size="sm" onClick={applyUpdate}>
        Refresh
      </Button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
      </button>
    </div>
  );
}
