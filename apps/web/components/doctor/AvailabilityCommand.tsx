"use client";

import { useState } from "react";
import { Check, Undo2 } from "lucide-react";

import { CommandField } from "@/components/doctor/CommandField";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { parseDoctorCommand } from "@/lib/data";
import type { AvailabilityPatch, Doctor, DoctorCommandResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  "Not available on Sunday and Monday",
  "Open 10 to 5, closed on Saturday",
  "Pause bookings for today",
] as const;

export interface AvailabilityCommandProps {
  doctor: Doctor;
  busy: boolean;
  onSave: (patch: AvailabilityPatch) => Promise<Doctor | null>;
}

/**
 * Voice (Wispr Flow) availability updates for the settings tab.
 *
 * The doctor speaks, the backend turns the sentence into a schedule patch, the
 * panel echoes it back in their own words with a before/after ledger, and only
 * "Apply changes" writes to the clinic. Confirming goes through the same
 * availability endpoint as the manual form, so the queue and the QR page see it
 * on their next poll.
 */
export function AvailabilityCommand({
  doctor,
  busy,
  onSave,
}: AvailabilityCommandProps): React.JSX.Element {
  const [text, setText] = useState("");
  const [spoken, setSpoken] = useState("");
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<DoctorCommandResponse | null>(null);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    const sentence = text.trim();
    if (!sentence || parsing) return;
    setParsing(true);
    setApplied(false);
    setError(null);
    try {
      const parsed = await parseDoctorCommand(doctor.id, sentence);
      setSpoken(sentence);
      setResult(parsed);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "Could not read that command.");
    } finally {
      setParsing(false);
    }
  };

  const apply = async (): Promise<void> => {
    if (!result?.patch || applying) return;
    setApplying(true);
    setError(null);
    try {
      const updated = await onSave(result.patch);
      if (!updated) {
        setError("The clinic did not accept that change. Try again.");
        return;
      }
      setApplied(true);
      setResult(null);
      setText("");
      setSpoken("");
    } finally {
      setApplying(false);
    }
  };

  const discard = (): void => {
    setResult(null);
    setApplied(false);
    setError(null);
  };

  const hasChanges = Boolean(result?.patch && result.changes.length > 0);

  return (
    <Card className="overflow-hidden">
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="micro-text text-ink-muted">Availability</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
              Say your schedule, confirm it once
            </h2>
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-ink-muted">
              Days off, opening hours and pausing bookings. Nothing changes until you confirm, and
              the walk-in QR page picks it up on its next check.
            </p>
          </div>
        </div>

        <CommandField
          className="mt-4"
          label="What changed?"
          placeholder="“I am not available on Sunday and Monday”"
          examples={EXAMPLES}
          action="Preview"
          value={text}
          onChange={(next) => {
            setText(next);
            setApplied(false);
          }}
          onSubmit={() => void submit()}
          busy={parsing}
        />

        {error ? (
          <p role="alert" className="mt-3 rounded-xl bg-alert-soft px-3.5 py-2.5 text-[12px] text-alert">
            {error}
          </p>
        ) : null}

        {applied ? (
          <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-live" role="status">
            <Check className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            Schedule updated. Today&apos;s queue and the QR page now use it.
          </p>
        ) : null}
      </div>

      {result ? (
        <div className="border-t border-line bg-surface/40 px-5 py-4 sm:px-6">
          <p className="micro-text text-ink-faint">You said</p>
          <p className="mt-1.5 font-serif text-[15px] italic leading-snug text-ink">
            &ldquo;{spoken}&rdquo;
          </p>

          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-secondary">{result.message}</p>

          {result.changes.length > 0 ? (
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
              {result.changes.map((change) => (
                <li
                  key={change.field}
                  aria-label={`${change.label}: ${change.before} becomes ${change.after}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3.5 py-2.5"
                >
                  <span className="micro-text text-ink-muted">{change.label}</span>
                  <span className="font-mono text-[11px]">
                    <span className="text-ink-faint">{change.before}</span>
                    <span className="px-1.5 text-ink-faint" aria-hidden="true">
                      →
                    </span>
                    <span className="text-ink">{change.after}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {hasChanges ? (
              <Button onClick={() => void apply()} loading={applying} disabled={busy && !applying}>
                {!applying ? <Check className="size-4" strokeWidth={1.8} aria-hidden="true" /> : null}
                Apply changes
              </Button>
            ) : null}
            <Button
              variant="ghost"
              onClick={discard}
              disabled={applying}
              className={cn(!hasChanges && "order-first")}
            >
              {hasChanges ? (
                "Discard"
              ) : (
                <>
                  <Undo2 className="size-4" strokeWidth={1.6} aria-hidden="true" />
                  Clear
                </>
              )}
            </Button>
            {result.used_llm ? (
              <Pill tone="info" className="ml-auto">
                Model-assisted
              </Pill>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
