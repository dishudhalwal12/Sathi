"use client";

import { useEffect, useState } from "react";
import { Download, Share, Smartphone, X } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";

/** Install / add-to-home-screen card. Renders nothing until the browser signals intent. */
export function InstallPromptCard(): React.JSX.Element | null {
  const { canInstall, installed, isIos, promptInstall, dismiss } = useInstallPrompt();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  if (installed) {
    return (
      <Card className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-300">
          <Smartphone className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-medium text-ink">Saathi is installed</p>
          <p className="text-xs text-ink-muted">Launch it from your home screen — it works offline.</p>
        </div>
      </Card>
    );
  }
  if (!canInstall && !isIos) return null;

  return (
    <Card glow className="flex h-full flex-col">
      <CardHeader
        icon={<Download className="size-4" aria-hidden="true" />}
        title="Keep Saathi on your home screen"
        description="Full-screen, offline-ready, no app store needed."
        action={
          canInstall ? (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss install suggestion"
              className="grid size-8 place-items-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null
        }
      />
      <div className="mt-auto space-y-3">
        {canInstall ? (
          <Button
            onClick={() => void promptInstall()}
            className="w-full"
            aria-label="Install the Saathi app"
          >
            <Download className="size-4" aria-hidden="true" />
            Install app
          </Button>
        ) : (
          <ol className="space-y-2 text-sm text-ink-muted">
            <li className="flex items-center gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs text-saathi-300">
                1
              </span>
              <span>
                Tap <Share className="inline size-3.5 align-[-2px]" aria-hidden="true" /> Share in
                Safari
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs text-saathi-300">
                2
              </span>
              Choose <strong className="font-medium text-ink">Add to Home Screen</strong>
            </li>
          </ol>
        )}
        <Badge tone="accent" dot>
          Installable PWA
        </Badge>
      </div>
    </Card>
  );
}
