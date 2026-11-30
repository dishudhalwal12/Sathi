"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Printer, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import type { Doctor } from "@/lib/types";

export interface QrViewProps {
  doctor: Doctor;
}

export function QrView({ doctor }: QrViewProps): React.JSX.Element {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const checkinUrl = origin ? `${origin}/checkin/${doctor.id}` : "";
  const posterLine =
    doctor.booking_mode === "TOKEN" ? "Scan to get your token" : "Scan to check in";

  const copyLink = async (): Promise<void> => {
    if (!checkinUrl) return;
    try {
      await navigator.clipboard.writeText(checkinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be blocked; the URL is visible below */
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="micro-text text-ink-muted">Walk-in QR</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
              One poster, no queue at the desk
            </h2>
            <p className="mt-1 max-w-lg text-[12px] leading-relaxed text-ink-muted">
              Print this for the reception wall. Patients scan it, enter their name and mobile,
              and get a token on their phone.
            </p>
          </div>
          <Pill tone={doctor.is_accepting_bookings ? "live" : "wait"} dot>
            {doctor.is_accepting_bookings ? "Accepting walk-ins" : "Walk-ins paused"}
          </Pill>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button onClick={() => window.print()}>
            <Printer className="size-4" strokeWidth={1.6} aria-hidden="true" />
            Print clinic poster
          </Button>
          <Button variant="outline" onClick={() => void copyLink()}>
            {copied ? (
              <Check className="size-4" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Copy className="size-4" strokeWidth={1.6} aria-hidden="true" />
            )}
            {copied ? "Link copied" : "Copy check-in link"}
          </Button>
          {checkinUrl ? (
            <a
              href={checkinUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              Open check-in
              <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
        <Card className="flex items-center justify-center bg-surface/40 p-5 sm:p-8">
          <div className="print-poster w-full max-w-[340px] rounded-2xl border border-line bg-paper p-7 text-center shadow-hairline print:max-w-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-center gap-2">
              <BrandMark />
              <Wordmark />
            </div>
            <p className="micro-text mt-5 text-ink-muted">Walk-in check-in</p>
            <h3 className="mt-2 text-[22px] font-semibold leading-tight tracking-tight text-ink">
              {doctor.clinic_name}
            </h3>
            <p className="mt-1 text-[12px] text-ink-secondary">
              {doctor.full_name} · {doctor.specialization}
            </p>

            <div className="mt-5 inline-flex rounded-2xl border border-line bg-paper p-3">
              {checkinUrl ? (
                <QRCodeSVG
                  value={checkinUrl}
                  size={196}
                  bgColor="#FFFFFF"
                  fgColor="#18181B"
                  level="M"
                  title={`Check in at ${doctor.clinic_name}`}
                />
              ) : (
                <span className="grid size-[196px] place-items-center rounded-xl bg-surface">
                  <QrCode className="size-10 text-ink-faint" strokeWidth={1.4} aria-hidden="true" />
                </span>
              )}
            </div>

            <p className="mt-5 text-[15px] font-medium text-ink">{posterLine}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
              No app needed. Save the token on your phone.
            </p>
            <p className="mt-4 border-t border-line pt-3 text-[10px] leading-relaxed text-ink-muted">
              {doctor.address}
              <br />
              {doctor.city} · {doctor.pincode}
            </p>
            <p className="mt-3 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-faint">
              Powered by Saathi
            </p>
          </div>
        </Card>

        <div className="space-y-3">
          <Card className="p-5">
            <p className="micro-text text-ink-muted">How it works</p>
            <ol className="mt-3 space-y-3">
              {[
                "Patient scans the QR at the clinic entrance.",
                "Enters name, mobile and an optional reason.",
                "Gets a token number and live queue position on their phone.",
              ].map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink font-mono text-[10px] text-paper">
                    {index + 1}
                  </span>
                  <span className="text-[12.5px] leading-relaxed text-ink-secondary">{step}</span>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="p-5">
            <p className="micro-text text-ink-muted">Check-in link</p>
            <p className="mt-2 break-all rounded-lg bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-ink-secondary">
              {checkinUrl || "Preparing link…"}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
              Works on the LAN or a tunnel. The QR always uses the origin the clinic opened this
              dashboard from.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
