"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  ChevronRight,
  MessageCircle,
  Sparkles,
  Volume2,
  Waves,
} from "lucide-react";

import { InstallPromptCard } from "@/components/home/InstallPromptCard";
import { QrCard } from "@/components/home/QrCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { MicButton } from "@/components/ui/MicButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { useHealth } from "@/hooks/useHealth";
import { useRecorder } from "@/hooks/useRecorder";
import { useSessions } from "@/hooks/useSessions";
import { usePreferences, type LanguageHint } from "@/hooks/useSettings";
import { transcribe, type SttResponse } from "@/lib/api";
import { STORAGE_KEYS, writeStoredString } from "@/lib/storage";
import { formatDuration, formatRelativeTime, languageLabel } from "@/lib/utils";

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: LanguageHint;
  label: string;
  sublabel: string;
}> = [
  { value: "auto", label: "Auto", sublabel: "detect" },
  { value: "hi", label: "हिंदी", sublabel: "Hindi" },
  { value: "en", label: "English", sublabel: "English" },
];

const GROOVE_OPTIONS = [
  {
    icon: Waves,
    title: "Bolo, main sun raha hoon",
    description: "Tap the mic and speak naturally — Hindi, English or a mix of both.",
  },
  {
    icon: Volume2,
    title: "Sunne mein maza aaye",
    description: "Every reply can be read aloud in a warm, natural voice.",
  },
  {
    icon: BrainCircuit,
    title: "Yaad rakhta hoon",
    description: "Conversations are saved so you can pick up where you left off.",
  },
] as const;

export default function HomePage(): React.JSX.Element {
  const router = useRouter();
  const { prefs, setPref } = usePreferences();
  const recorder = useRecorder();
  const { health, state: healthState, error: healthError } = useHealth({ pollMs: 30_000 });
  const { sessions, loading: sessionsLoading, error: sessionsError, refresh } = useSessions();

  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState<SttResponse | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const micState = transcribing ? "processing" : recorder.state;

  const handleMic = async (): Promise<void> => {
    setVoiceError(null);

    if (recorder.state === "recording") {
      const blob = await recorder.stop();
      if (!blob) return;
      setTranscribing(true);
      try {
        const result = await transcribe(blob, { language: prefs.language });
        if (!result.text.trim()) {
          setVoiceError("Saathi couldn't hear that. Try again a little closer to the mic.");
          return;
        }
        setTranscript(result);
      } catch (caught) {
        setVoiceError(
          caught instanceof Error
            ? caught.message
            : "Could not transcribe that. Is the backend running?",
        );
      } finally {
        setTranscribing(false);
      }
      return;
    }

    if (recorder.state === "error") recorder.cancel();
    setTranscript(null);
    await recorder.start();
  };

  const continueInChat = (): void => {
    if (!transcript?.text.trim()) return;
    writeStoredString(
      STORAGE_KEYS.draft,
      JSON.stringify({ text: transcript.text, language: transcript.language ?? "auto" }),
    );
    router.push("/chat?voice=1");
  };

  const micHint =
    micState === "recording"
      ? `${formatDuration(recorder.durationMs)} · Listening — tap to stop`
      : micState === "requesting"
        ? "Opening your microphone…"
        : micState === "processing"
          ? "Transcribing your voice…"
          : micState === "error"
            ? (recorder.error ?? "Microphone unavailable.")
            : "Tap to speak · बोलने के लिए दबाएँ";

  const stats = [
    {
      label: "Speech → text",
      value: health?.stt_model ?? "—",
      ready: health?.models_ready?.stt === true,
      icon: Waves,
    },
    {
      label: "Voice replies",
      value: health?.tts_engine ?? "—",
      ready: health?.models_ready?.tts === true,
      icon: Volume2,
    },
    {
      label: "Language brain",
      value: health?.llm_configured ? "Connected" : "Not configured",
      ready: health?.llm_configured === true,
      icon: BrainCircuit,
    },
  ] as const;

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* ---------------------------------------------------------------- hero */}
      <section className="animate-rise text-center">
        <Badge tone="accent" dot pulse className="mx-auto">
          Bilingual voice companion
        </Badge>
        <h1 className="mx-auto mt-5 max-w-2xl text-3xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-5xl">
          Namaste, main{" "}
          <span className="bg-gradient-to-r from-saathi-300 via-saathi-400 to-saathi-600 bg-clip-text text-transparent">
            Saathi
          </span>{" "}
          hoon.
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
          Baat karein? Hindi ya English — Saathi listens, speaks back, and remembers.{" "}
          <span lang="hi" className="text-saathi-200/90">
            बोलिए, साथी सुन रहा है।
          </span>
        </p>
      </section>

      {/* ----------------------------------------------------------- voice dock */}
      <Card
        glow
        className="mx-auto flex max-w-xl flex-col items-center gap-6 border-saathi-500/25 bg-gradient-to-b from-surface-1/95 to-surface-2/60 px-6 py-8 sm:px-9 sm:py-10"
      >
        <SegmentedControl
          options={LANGUAGE_OPTIONS}
          value={prefs.language}
          onChange={(value) => setPref("language", value)}
          label="Preferred language"
          size="sm"
          className="w-full max-w-xs"
        />

        <MicButton
          state={micState}
          level={recorder.level}
          size="xl"
          label={
            recorder.state === "recording"
              ? "Stop recording"
              : "Start voice recording — talk to Saathi"
          }
          hint={micHint}
          onClick={() => void handleMic()}
        />

        {recorder.state === "recording" ? (
          <div className="flex items-end gap-1" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((index) => (
              <span
                key={index}
                className="w-1.5 origin-bottom rounded-full bg-saathi-400/80"
                style={{
                  height: `${10 + Math.round(recorder.level * 34 * (1 - Math.abs(3 - index) / 4))}px`,
                  transition: "height 90ms linear",
                }}
              />
            ))}
          </div>
        ) : null}

        {voiceError ? (
          <p
            role="alert"
            className="w-full rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-center text-sm text-rose-200"
          >
            {voiceError}
          </p>
        ) : null}

        {recorder.state === "error" && !voiceError ? (
          <p role="alert" className="text-center text-sm text-rose-200">
            {recorder.error}
          </p>
        ) : null}

        {transcript ? (
          <div className="animate-rise w-full rounded-2xl border border-saathi-500/30 bg-saathi-500/10 p-4">
            <div className="flex items-center justify-between gap-2">
              <Badge tone="accent" dot>
                Heard · {languageLabel(transcript.language)}
              </Badge>
              <button
                type="button"
                onClick={() => setTranscript(null)}
                className="rounded-lg px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
              >
                Speak again
              </button>
            </div>
            <p className="mt-2 text-left text-sm leading-relaxed text-ink" lang="hi">
              “{transcript.text}”
            </p>
            <Button className="mt-3 w-full" onClick={continueInChat}>
              Continue in chat
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}

        <p className="text-center text-[0.7rem] leading-relaxed text-ink-subtle">
          Your microphone is only used while you record. Audio goes to Saathi&apos;s server for
          transcription.
        </p>
      </Card>

      {/* ------------------------------------------------------------ status */}
      <section aria-labelledby="status-heading">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 id="status-heading" className="text-sm font-semibold tracking-tight text-ink">
              Saathi&apos;s engines
            </h2>
            <p className="text-xs text-ink-muted">
              {healthState === "offline"
                ? (healthError ?? "Backend unreachable — cached UI still works.")
                : "Live status from the local backend."}
            </p>
          </div>
          <Badge tone={healthState === "online" ? "success" : healthState === "degraded" ? "warning" : healthState === "loading" ? "neutral" : "danger"} dot pulse={healthState === "loading"}>
            {healthState === "online"
              ? "All systems go"
              : healthState === "degraded"
                ? "Warming up"
                : healthState === "loading"
                  ? "Checking"
                  : "Offline"}
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label} className="p-4">
                <div className="flex items-center gap-2 text-xs text-ink-subtle">
                  <Icon className="size-3.5" aria-hidden="true" />
                  {stat.label}
                </div>
                <p className="mt-2 truncate font-mono text-sm text-ink" title={stat.value}>
                  {stat.value}
                </p>
                <span
                  className={`mt-2 inline-flex items-center gap-1 text-[0.68rem] ${
                    stat.ready ? "text-emerald-300 light:text-emerald-600" : "text-ink-subtle"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      stat.ready ? "bg-emerald-400" : "bg-ink-subtle/60"
                    }`}
                  />
                  {stat.ready ? "Ready" : "Unavailable"}
                </span>
              </Card>
            );
          })}
        </div>
      </section>

      {/* ---------------------------------------------------------- features */}
      <section aria-label="How Saathi works" className="grid gap-3 sm:grid-cols-3">
        {GROOVE_OPTIONS.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.title} className="p-4">
              <span className="grid size-9 place-items-center rounded-xl border border-saathi-500/25 bg-saathi-500/10 text-saathi-300">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-sm font-semibold text-ink">{feature.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">{feature.description}</p>
            </Card>
          );
        })}
      </section>

      {/* -------------------------------------------------------- install/QR */}
      <section aria-label="Install Saathi" className="grid gap-4 md:grid-cols-2">
        <InstallPromptCard />
        <QrCard />
      </section>

      {/* ---------------------------------------------------------- sessions */}
      <Card>
        <CardHeader
          icon={<MessageCircle className="size-4" aria-hidden="true" />}
          title="Recent conversations"
          description="Saved on Saathi's server so you can continue any thread."
          action={
            <Link
              href="/chat"
              className="inline-flex items-center gap-1 rounded-xl border border-line-strong bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-saathi-500/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
            >
              New chat
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        />

        {sessionsLoading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading conversations">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-14 animate-pulse rounded-2xl border border-line bg-surface-2/60"
              />
            ))}
          </div>
        ) : sessionsError ? (
          <div className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface-2/50 p-4">
            <p className="text-sm text-ink-muted">{sessionsError}</p>
            <Button size="sm" variant="secondary" onClick={refresh}>
              Try again
            </Button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center">
            <Sparkles className="mx-auto size-5 text-saathi-300" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-ink">No conversations yet</p>
            <p className="mt-1 text-xs text-ink-muted">
              Tap the mic above, or start typing in chat.
            </p>
            <Link
              href="/chat"
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-br from-saathi-500 to-saathi-700 px-4 text-sm font-medium text-white shadow-[0_10px_30px_-14px_rgba(109,93,252,0.9)] transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1"
            >
              Start a chat
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <ul className="space-y-2">
            {sessions.slice(0, 4).map((session) => (
              <li key={session.id}>
                <Link
                  href={`/chat?session=${encodeURIComponent(session.id)}`}
                  className="group flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 px-4 py-3 transition-colors hover:border-saathi-500/50 hover:bg-surface-3/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-saathi-500/12 text-saathi-300">
                    <MessageCircle className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {session.title ?? "Untitled conversation"}
                    </span>
                    <span className="block text-xs text-ink-subtle">
                      {formatRelativeTime(session.updated_at ?? session.created_at)}
                      {typeof session.message_count === "number"
                        ? ` · ${session.message_count} messages`
                        : ""}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {transcribing ? (
        <p className="flex items-center justify-center gap-2 text-xs text-ink-subtle" role="status">
          <Spinner size="sm" />
          Transcribing your voice…
        </p>
      ) : null}
    </div>
  );
}
