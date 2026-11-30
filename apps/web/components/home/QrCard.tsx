"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ScanLine } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { Card, CardHeader } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";

/** QR code that opens the app origin on a phone (computed client-side). */
export function QrCard(): React.JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setUrl(window.location.origin);
  }, []);

  const copy = useCallback(async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable — QR remains the fallback */
    }
  }, [url]);

  const isLocalhost = url ? /localhost|127\.0\.0\.1|\[::1\]/.test(url) : false;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        icon={<ScanLine className="size-4" aria-hidden="true" />}
        title="Open on your phone"
        description="Scan with your camera to get the same app on mobile."
      />

      <div className="mt-auto flex flex-col items-center gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="rounded-2xl bg-white p-2.5 shadow-[0_16px_45px_-20px_rgba(109,93,252,0.7)] ring-1 ring-white/40">
          {url ? (
            <QRCodeSVG
              value={url}
              size={116}
              level="M"
              marginSize={1}
              bgColor="#ffffff"
              fgColor="#171427"
              title="QR code linking to Saathi"
            />
          ) : (
            <div className="grid size-[116px] place-items-center">
              <Spinner size="md" label="Preparing QR code" />
            </div>
          )}
        </div>

        <div className="w-full space-y-2 sm:w-auto sm:flex-1 sm:pl-4">
          <p className="break-all text-center font-mono text-[0.7rem] text-ink-subtle sm:text-left">
            {url ?? "…"}
          </p>
          <button
            type="button"
            onClick={() => void copy()}
            disabled={!url}
            className="mx-auto flex items-center gap-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-saathi-500/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 disabled:opacity-50 sm:mx-0"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {copied ? "Link copied" : "Copy link"}
          </button>
          {isLocalhost ? (
            <p className="text-center text-[0.7rem] leading-relaxed text-amber-300/90 sm:text-left">
              On localhost? Scan only works from your Mac&apos;s LAN IP.
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
