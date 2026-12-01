"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search, Settings2, Sparkles, UserRound, X } from "lucide-react";

import { CommandField } from "@/components/doctor/CommandField";
import {
  EmergencyPill,
  SourcePill,
  StatusPill,
} from "@/components/doctor/DoctorPills";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { parseDoctorCommand, searchDoctorPatients } from "@/lib/data";
import type { Doctor, DoctorCommandResponse, PatientSearchResponse } from "@/lib/types";
import {
  cn,
  formatBookingDate,
  formatClock,
  formatSlotTime,
  initials,
} from "@/lib/utils";

const COMMAND_EXAMPLES = [
  "Find Meera Joshi",
  "Aarav Gupta ka record dikhao",
  "Imran Sheikh ki history",
] as const;

export interface PatientsViewProps {
  doctor: Doctor;
  /** Lets a schedule command handed in here continue on the settings tab. */
  onOpenSettings?: () => void;
}

function CommandNotice({
  result,
  onOpenSettings,
  onDismiss,
}: {
  result: DoctorCommandResponse;
  onOpenSettings?: () => void;
  onDismiss: () => void;
}): React.JSX.Element {
  const schedule = result.intent === "availability";
  return (
    <div
      role="status"
      className={cn(
        "mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl px-3.5 py-2.5 text-[12px]",
        schedule ? "bg-surface text-ink-secondary" : "bg-live-soft text-live",
      )}
    >
      {schedule ? (
        <Settings2 className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
      ) : (
        <Sparkles className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">{result.message}</span>
      {schedule && onOpenSettings ? (
        <Button variant="ghost" size="sm" onClick={onOpenSettings}>
          Open availability
        </Button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="rounded-full p-1 text-ink-faint transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        <X className="size-3" strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );
}

export function PatientsView({ doctor, onOpenSettings }: PatientsViewProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<PatientSearchResponse["results"]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [command, setCommand] = useState("");
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandResult, setCommandResult] = useState<DoctorCommandResponse | null>(null);
  const expandNextResult = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    searchDoctorPatients(doctor.id, debounced)
      .then((response) => {
        if (cancelled) return;
        setResults(response.results);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Could not search patients.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [doctor.id, debounced]);

  // A spoken "find Meera" should land on the record, not just filter the list.
  useEffect(() => {
    if (!expandNextResult.current) return;
    expandNextResult.current = false;
    if (results.length > 0) setExpanded(results[0]?.patient.id ?? null);
  }, [results]);

  const runCommand = async (): Promise<void> => {
    const sentence = command.trim();
    if (!sentence || commandBusy) return;
    setCommandBusy(true);
    try {
      const parsed = await parseDoctorCommand(doctor.id, sentence);
      setCommandResult(parsed);
      if (parsed.intent === "patient_search" && parsed.patient_query) {
        const next = parsed.patient_query;
        setQuery(next);
        setDebounced(next.trim());
        expandNextResult.current = true;
        setCommand("");
      }
    } catch (caught) {
      setCommandResult({
        intent: "unknown",
        message: caught instanceof Error ? caught.message : "Could not read that command.",
        patch: null,
        changes: [],
        patient_query: null,
        used_llm: false,
      });
    } finally {
      setCommandBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="micro-text text-ink-muted">Patients &amp; calls</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">Patient records</h2>
            <p className="mt-1 text-[12px] text-ink-muted">
              Ask for a patient by voice, or search by name, mobile or SAATHI ID. Open a record to
              read the AI call transcript.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11px] text-ink-muted">
            <UserRound className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            {results.length} {results.length === 1 ? "patient" : "patients"}
          </span>
        </div>

        <CommandField
          className="mt-4"
          label="Find a patient by voice"
          placeholder="“Find Meera Joshi” or “Aarav ka record dikhao”"
          examples={COMMAND_EXAMPLES}
          action="Search"
          value={command}
          onChange={setCommand}
          onSubmit={() => void runCommand()}
          busy={commandBusy}
        />

        {commandResult ? (
          <CommandNotice
            result={commandResult}
            onOpenSettings={onOpenSettings}
            onDismiss={() => setCommandResult(null)}
          />
        ) : null}

        <div className="mt-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-line" />
          <span className="micro-text text-ink-faint">or search by hand</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <label htmlFor="patient-search" className="sr-only">
            Search patients
          </label>
          <input
            id="patient-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, 98765…, or SAATHI-4821"
            className="h-11 w-full rounded-xl border border-line bg-paper pl-9 pr-9 text-sm text-ink placeholder:text-ink-muted focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              <X className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </Card>

      {error ? (
        <p role="alert" className="rounded-xl bg-alert-soft px-4 py-3 text-sm text-alert">
          {error}
        </p>
      ) : null}

      {loading && results.length === 0 ? (
        <Card className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-ink-muted">
          <Spinner />
          Loading patient records…
        </Card>
      ) : results.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">No patients match “{debounced}”</p>
          <p className="mt-1 text-[12px] text-ink-muted">
            Try a shorter name, the full mobile number, or a SAATHI ID.
          </p>
        </Card>
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {results.map((result) => {
            const isOpen = expanded === result.patient.id;
            const hasEmergency = result.transcripts.some(
              (transcript) => transcript.emergency_triggered,
            );
            return (
              <div key={result.patient.id}>
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : result.patient.id)}
                  aria-expanded={isOpen}
                  aria-controls={`patient-panel-${result.patient.id}`}
                  className={cn(
                    "flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors sm:px-6",
                    "hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink",
                    isOpen && "bg-surface/55",
                  )}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-pill text-[11px] font-medium text-ink">
                    {initials(result.patient.full_name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-ink">
                        {result.patient.full_name}
                      </span>
                      {hasEmergency ? <EmergencyPill /> : null}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
                      <span className="font-mono uppercase tracking-wide">
                        {result.patient.user_code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{result.patient.phone}</span>
                      <span aria-hidden="true">·</span>
                      <span>{result.visit_count} visits</span>
                    </span>
                  </span>
                  <span className="hidden text-right sm:block">
                    <span className="micro-text block text-ink-muted">Last visit</span>
                    <span className="mt-1 block text-[11px] text-ink-secondary">
                      {result.last_visit ? formatBookingDate(result.last_visit) : "—"}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-ink-muted transition-transform",
                      isOpen && "rotate-180",
                    )}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>

                {isOpen ? (
                  <div
                    id={`patient-panel-${result.patient.id}`}
                    className="grid gap-5 border-t border-line bg-surface/35 px-5 py-5 sm:px-6 lg:grid-cols-[0.9fr_1.1fr]"
                  >
                    <section aria-label="Visit history">
                      <p className="micro-text text-ink-muted">Visit history</p>
                      <ul className="mt-2.5 space-y-2">
                        {result.bookings.map((booking) => (
                          <li
                            key={booking.id}
                            className="rounded-lg border border-line bg-paper px-3 py-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[12px] font-medium text-ink">
                                {formatBookingDate(booking.booking_date)}
                              </p>
                              <StatusPill status={booking.status} />
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <SourcePill source={booking.source} />
                              <span className="font-mono text-[10px] text-ink-muted">
                                {booking.token_number !== null
                                  ? `#${String(booking.token_number).padStart(2, "0")}`
                                  : formatSlotTime(booking.slot_time)}
                              </span>
                            </div>
                            {booking.symptoms_summary ? (
                              <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-ink-secondary">
                                {booking.symptoms_summary}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </section>

                    <section aria-label="AI call transcripts">
                      <p className="micro-text text-ink-muted">AI call transcript</p>
                      <div className="mt-2.5 space-y-3">
                        {result.transcripts.map((transcript) => (
                          <article
                            key={transcript.id}
                            className="rounded-lg border border-line bg-paper p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] font-medium text-ink-secondary">
                                {transcript.summary ?? "Voice call"}
                              </p>
                              {transcript.emergency_triggered ? <EmergencyPill /> : null}
                            </div>
                            <ol className="mt-2 space-y-2">
                              {transcript.messages.map((message, index) => (
                                <li key={`${transcript.id}-${index}`} className="text-[11.5px] leading-relaxed">
                                  <span className="micro-text mr-2 text-ink-muted">
                                    {message.role === "user" ? "Patient" : "Saathi"}
                                  </span>
                                  <span className="text-ink-secondary">{message.text}</span>
                                  <span className="ml-1.5 font-mono text-[9px] text-ink-faint">
                                    {formatClock(message.ts)}
                                  </span>
                                </li>
                              ))}
                            </ol>
                          </article>
                        ))}
                      </div>
                    </section>
                  </div>
                ) : null}
              </div>
            );
          })}
        </Card>
      )}

      <p className="px-1 text-[11px] text-ink-muted">
        Showing up to 50 records. Transcripts are scoped to this clinic and auto-delete after 30
        days.
      </p>
    </div>
  );
}
