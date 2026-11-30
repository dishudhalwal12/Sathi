"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";

import { AuthModal } from "@/components/patient/AuthModal";
import { EmergencyNotice } from "@/components/patient/EmergencyNotice";
import { PatientHeader } from "@/components/patient/PatientHeader";
import { TextInputBar } from "@/components/patient/TextInputBar";
import { TranscriptFeed } from "@/components/patient/TranscriptFeed";
import { VoiceOrb } from "@/components/patient/VoiceOrb";
import { BookingCard } from "@/components/shared/BookingCard";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { useMuted } from "@/hooks/useMuted";
import { usePatientSession } from "@/hooks/usePatientSession";
import { useVoiceCall, type CallPhase } from "@/hooks/useVoiceCall";
import { useVoiceHealth } from "@/hooks/useVoiceHealth";
import { isMockMode } from "@/lib/mode";
import type { Patient } from "@/lib/types";

const SUGGESTIONS = [
  "Dentist ke liye appointment chahiye",
  "Aaj ka token number kya hai?",
  "Doctor ki fee kitni hai?",
] as const;

function statusText(phase: CallPhase, error: string | null, reconnecting: boolean): string {
  if (reconnecting) return "Reconnecting… your transcript is safe.";
  switch (phase) {
    case "idle":
      return "Speak naturally — I'll answer when you pause.";
    case "connecting":
      return "Connecting you to Saathi…";
    case "listening":
      return "Listening… pause and I'll answer.";
    case "transcribing":
      return "Got it — transcribing…";
    case "thinking":
      return "Saathi is thinking…";
    case "speaking":
      return "Saathi is speaking — start talking to interrupt.";
    case "ended":
      return "Call ended. Your transcript stays in this tab.";
    case "error":
      return error ?? "Saathi could not connect. Please try again.";
  }
}

export default function PatientVoicePage(): React.JSX.Element {
  const { patient, hydrated, setPatient, signOut } = usePatientSession();
  const { muted, toggleMuted } = useMuted();
  const call = useVoiceCall(patient, { muted });
  const voice = useVoiceHealth();

  const [mockMode, setMockMode] = useState(process.env.NEXT_PUBLIC_USE_MOCKS !== "false");
  const [debugMode, setDebugMode] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [composer, setComposer] = useState("");
  const pendingTextRef = useRef<string | null>(null);
  const emergencyRef = useRef<HTMLDivElement>(null);
  const bookingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMockMode(isMockMode());
    setDebugMode(new URLSearchParams(window.location.search).has("debug"));
  }, []);

  // Keep the two critical results in view even when the transcript is long.
  useEffect(() => {
    if (!call.emergency) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    emergencyRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "center",
    });
  }, [call.emergency]);

  useEffect(() => {
    if (!call.booking) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bookingRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [call.booking]);

  const focusComposer = useCallback((): void => {
    document.getElementById("patient-message")?.focus();
  }, []);

  const openAccount = useCallback((): void => {
    setAuthOpen(true);
  }, []);

  const handleAuthenticated = useCallback(
    (next: Patient, autoStartCall: boolean): void => {
      setPatient(next);
      if (!autoStartCall) {
        // Signup keeps the modal open on the "save your ID" confirmation step.
        // Keep any message the patient typed before auth visible in the composer.
        if (pendingTextRef.current) setComposer(pendingTextRef.current);
        return;
      }
      setAuthOpen(false);

      const pending = pendingTextRef.current;
      pendingTextRef.current = null;

      if (pending) {
        setComposer("");
        void call.sendText(pending, next);
        return;
      }
      void call.start(next);
    },
    [call, setPatient],
  );

  const handleStartCall = useCallback(
    (next: Patient): void => {
      setPatient(next);
      setAuthOpen(false);

      const pending = pendingTextRef.current;
      pendingTextRef.current = null;
      if (pending) {
        setComposer("");
        void call.sendText(pending, next);
        return;
      }
      void call.start(next);
    },
    [call, setPatient],
  );

  const handleSignOut = useCallback((): void => {
    call.reset();
    signOut();
    setComposer("");
    pendingTextRef.current = null;
  }, [call, signOut]);

  const voiceInputBlocked = !mockMode && voice.sttReady === false;

  const handleOrb = useCallback((): void => {
    if (!hydrated) return;
    if (!patient) {
      setAuthOpen(true);
      return;
    }

    if (call.phase === "listening") {
      void call.stopListening();
      return;
    }
    if (call.connection === "connecting") return;

    if (call.reconnecting || voiceInputBlocked) {
      focusComposer();
      return;
    }

    if (mockMode) {
      if (call.connected) {
        focusComposer();
        return;
      }
      if (call.phase === "ended" || call.phase === "error") call.reset();
      void call.start(patient);
      return;
    }

    if (!call.micSupported) {
      focusComposer();
      return;
    }

    if (call.connected) {
      void call.startListening();
      return;
    }

    if (call.phase === "ended" || call.phase === "error") call.reset();
    void call.start(patient);
  }, [
    call,
    focusComposer,
    hydrated,
    mockMode,
    patient,
    voiceInputBlocked,
  ]);

  const handleSend = useCallback(
    (text: string): void => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setComposer("");
      if (!patient) {
        pendingTextRef.current = trimmed;
        setAuthOpen(true);
        return;
      }
      void call.sendText(trimmed, patient);
    },
    [call, patient],
  );

  const idleWithHistory =
    !call.isActive && call.phase !== "error" && call.turns.length === 0 && !call.booking;
  const showSuggestions = idleWithHistory && !call.emergency;

  const readyCopy =
    call.phase === "idle" && call.connected
      ? mockMode
        ? "Saathi is ready. Type below to continue."
        : call.turns.length > 0
          ? "I'm listening — just speak, or type below."
          : null
      : null;

  const status = voiceInputBlocked && call.phase === "idle"
    ? "Voice input is unavailable — type below."
    : call.micState === "requesting"
      ? "Opening your microphone…"
      : (readyCopy ?? statusText(call.phase, call.error, call.reconnecting));

  const helper =
    call.phase === "idle" && call.turns.length === 0
      ? patient
        ? mockMode
          ? "Ask about a doctor, today's queue, or a new appointment. Saathi speaks Hindi, English and Hinglish."
          : "Speak naturally — Saathi listens continuously and stops when you pause. You can also type below."
        : "Tap Ask to speak, or type below. You'll only be asked for your name and mobile once."
      : call.phase === "ended"
        ? "Start again anytime — your SAATHI ID keeps your visits together."
        : null;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <PatientHeader
        patient={patient}
        muted={muted}
        hydrated={hydrated}
        onAccount={openAccount}
        onToggleMute={toggleMuted}
      />

      <main
        id="main"
        className="flex w-full flex-1 items-center justify-center px-3 py-5 sm:px-6 sm:py-10"
      >
        <div className="w-full max-w-[680px]">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
              <span className="micro-text text-ink-muted">Voice reception</span>

              {call.reconnecting ? (
                <div className="flex items-center gap-2.5">
                  <Pill tone="wait" dot pulse>
                    Reconnecting
                  </Pill>
                  <button
                    type="button"
                    onClick={call.endCall}
                    className="rounded-lg px-1.5 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    End call
                  </button>
                </div>
              ) : call.connected ? (
                <div className="flex items-center gap-2.5">
                  <Pill tone="live" dot pulse>
                    {call.isActive ? "Live call" : "Connected"}
                  </Pill>
                  <button
                    type="button"
                    onClick={call.endCall}
                    className="rounded-lg px-1.5 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    End call
                  </button>
                </div>
              ) : call.connection === "connecting" ? (
                <Pill tone="wait" dot pulse>
                  Connecting
                </Pill>
              ) : (
                <span className="micro-text inline-flex items-center gap-1.5 text-ink-muted">
                  <Lock className="size-3" strokeWidth={1.6} aria-hidden="true" />
                  Private
                </span>
              )}
            </div>

            <div className="px-4 pb-5 pt-7 sm:px-8 sm:pb-7">
              <div className="flex flex-col items-center text-center">
                {call.turns.length === 0 ? (
                  <p className="micro-text mb-5 text-ink-muted">Hindi · English · Hinglish</p>
                ) : null}

                <VoiceOrb phase={call.phase} onActivate={handleOrb} level={call.micLevel} />

                <p
                  id="call-status"
                  role="status"
                  aria-live="polite"
                  className={
                    call.phase === "error"
                      ? "mt-5 min-h-[20px] max-w-[420px] text-[13px] leading-relaxed text-alert"
                      : "mt-5 min-h-[20px] max-w-[440px] text-[13px] leading-relaxed text-ink-secondary"
                  }
                >
                  {status}
                </p>

                {!mockMode && call.connected && call.phase !== "ended" ? (
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                    Hands-free · just speak; no need to tap again.
                  </p>
                ) : null}

                {!mockMode && voice.ttsReady === false ? (
                  <p className="mt-1 max-w-[440px] text-[11px] leading-relaxed text-ink-muted">
                    Voice replies are unavailable — Saathi will answer in text.
                  </p>
                ) : null}

                {!mockMode && voice.checked && !call.micSupported ? (
                  <p className="mt-1 max-w-[440px] text-[11px] leading-relaxed text-ink-muted">
                    This browser can&apos;t record audio — type your question below.
                  </p>
                ) : null}

                {call.micError && !call.isActive ? (
                  <p role="alert" className="mt-1.5 max-w-[440px] text-[11px] leading-relaxed text-alert">
                    {call.micError}
                  </p>
                ) : null}

                {muted && call.isActive ? (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Voice replies muted — the transcript continues.
                  </p>
                ) : null}

                {helper ? (
                  <p className="mt-1 max-w-[430px] text-[13px] leading-relaxed text-ink-muted">
                    {helper}
                  </p>
                ) : null}

                {showSuggestions ? (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setComposer(suggestion)}
                        className="rounded-full border border-line bg-paper px-3 py-1.5 text-[11px] text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div ref={emergencyRef}>
                <EmergencyNotice
                  visible={call.emergency !== null}
                  message={call.emergency?.text ?? ""}
                  dial={call.emergency?.dial ?? "108"}
                  onDismiss={call.dismissEmergency}
                />
              </div>

              <TranscriptFeed turns={call.turns} streaming={call.streaming} />

              <div ref={bookingRef}>
                {call.booking ? <BookingCard booking={call.booking} /> : null}
              </div>
            </div>

            <TextInputBar value={composer} onChange={setComposer} onSubmit={handleSend} />
          </Card>

          {debugMode ? (
            <p className="mt-2 px-1 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
              TTFA {call.lastLatencyMs === null ? "—" : `${call.lastLatencyMs}ms`} ·{" "}
              {call.connection} · mic {call.micState} · {call.micDurationMs}ms
            </p>
          ) : null}

          <p className="mt-3 px-1 text-center text-[11px] leading-relaxed text-ink-muted sm:text-left">
            Saathi never diagnoses or prescribes medicines. In an emergency, call 108 or 112.
          </p>
        </div>
      </main>

      <footer className="px-4 pb-5 text-center text-[11px] text-ink-muted">
        Transcripts are private and auto-delete after 30 days.
      </footer>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        patient={patient}
        onAuthenticated={handleAuthenticated}
        onStartCall={handleStartCall}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
