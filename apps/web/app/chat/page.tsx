"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUp,
  MessageCircle,
  Mic,
  Plus,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChatBubble } from "@/components/ui/ChatBubble";
import { MicButton } from "@/components/ui/MicButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { usePreferences, type LanguageHint } from "@/hooks/useSettings";
import { useRecorder } from "@/hooks/useRecorder";
import { useSessions } from "@/hooks/useSessions";
import { useTts } from "@/hooks/useTts";
import {
  createSession,
  getSessionMessages,
  streamChat,
  transcribe,
  type ChatMessage,
} from "@/lib/api";
import { readStoredString, STORAGE_KEYS, writeStoredString } from "@/lib/storage";
import {
  ephemeralId,
  formatClock,
  formatRelativeTime,
  languageLabel,
  titleFromText,
} from "@/lib/utils";

interface UIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  streaming?: boolean;
  failed?: boolean;
}

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: LanguageHint;
  label: string;
  sublabel: string;
}> = [
  { value: "auto", label: "Auto", sublabel: "detect" },
  { value: "hi", label: "हिंदी", sublabel: "Hindi" },
  { value: "en", label: "English", sublabel: "English" },
];

const SUGGESTIONS = [
  { label: "Mera din plan karo", sublabel: "Plan my day" },
  { label: "Tell me a joke in Hindi", sublabel: "हल्का-फुल्का मज़ाक" },
  { label: "Practice English with me", sublabel: "Spoken practice" },
  { label: "Mujhe ek kahani sunao", sublabel: "Tell me a story" },
] as const;

function ChatFallback(): React.JSX.Element {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <div className="flex flex-col items-center gap-3 text-ink-muted">
        <Spinner size="lg" label="Loading Saathi" />
        <p className="text-sm">Waking Saathi up…</p>
      </div>
    </div>
  );
}

function ChatView(): React.JSX.Element {
  const searchParams = useSearchParams();
  const sessionParam = searchParams.get("session");

  const { prefs, setPref } = usePreferences();
  const recorder = useRecorder();
  const tts = useTts();
  const { sessions, addOptimistic, refresh: refreshSessions } = useSessions();

  const [activeSessionId, setActiveSessionId] = useState<string | null>(sessionParam);
  const [viewSessionId, setViewSessionId] = useState<string | null>(sessionParam);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [draftHint, setDraftHint] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const draftHandledRef = useRef(false);
  const lastMessageCountRef = useRef(0);

  /* ------------------------------------------------- restore a voice draft */
  useEffect(() => {
    if (draftHandledRef.current) return;
    draftHandledRef.current = true;
    const raw = readStoredString(STORAGE_KEYS.draft);
    if (!raw) return;
    writeStoredString(STORAGE_KEYS.draft, null);
    try {
      const parsed = JSON.parse(raw) as { text?: unknown };
      if (typeof parsed.text === "string" && parsed.text.trim()) {
        setInput(parsed.text.trim());
        setDraftHint(true);
        window.requestAnimationFrame(() => textareaRef.current?.focus());
      }
    } catch {
      /* ignore malformed drafts */
    }
  }, []);

  /* -------------------------------------------------- load a saved session */
  useEffect(() => {
    if (!viewSessionId) return;
    let cancelled = false;
    const controller = new AbortController();
    setMessages([]);
    setLoadingMessages(true);
    setSessionError(null);

    getSessionMessages(viewSessionId, controller.signal)
      .then((loaded) => {
        if (cancelled) return;
        setMessages(
          loaded
            .filter((message) => message.role !== "system")
            .map((message) => ({
              id: ephemeralId(),
              role: message.role === "assistant" ? ("assistant" as const) : ("user" as const),
              content: message.content,
              createdAt: new Date().toISOString(),
            })),
        );
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setSessionError(
          caught instanceof Error ? caught.message : "Could not load this conversation.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [viewSessionId, reloadKey]);

  /* -------------------------------------------------------- auto scrolling */
  useEffect(() => {
    const count = messages.length;
    if (count === 0) {
      lastMessageCountRef.current = 0;
      return;
    }
    if (count === lastMessageCountRef.current && !streaming) return;
    lastMessageCountRef.current = count;
    endRef.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
  }, [messages, streaming]);

  /* -------------------------------------------------------- textarea sizing */
  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => () => streamAbortRef.current?.abort(), []);

  const openSession = (id: string): void => {
    if (streaming) return;
    setActiveSessionId(id);
    setViewSessionId(id);
  };

  const newChat = (): void => {
    streamAbortRef.current?.abort();
    tts.stop();
    setMessages([]);
    setActiveSessionId(null);
    setViewSessionId(null);
    setInput("");
    setDraftHint(false);
    setStreamError(null);
    setSessionError(null);
    textareaRef.current?.focus();
  };

  const buildOutbound = (text: string): string => {
    if (prefs.language === "hi") return `${text}\n\n(Please reply in Hindi.)`;
    if (prefs.language === "en") return `${text}\n\n(Please reply in English.)`;
    return text;
  };

  const send = async (raw?: string): Promise<void> => {
    const text = (raw ?? input).trim();
    if (!text || streaming) return;

    setInput("");
    setDraftHint(false);
    setStreamError(null);
    setSessionError(null);

    const userMessage: UIMessage = {
      id: ephemeralId(),
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    const pendingId = ephemeralId();
    const history: ChatMessage[] = [...messages, userMessage]
      .filter((message) => message.content.trim().length > 0)
      .map((message) => ({
        role: message.role,
        content: message.id === userMessage.id ? buildOutbound(message.content) : message.content,
      }));

    setMessages((current) => [
      ...current,
      userMessage,
      {
        id: pendingId,
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
        streaming: true,
      },
    ]);
    setStreaming(true);

    const controller = new AbortController();
    streamAbortRef.current = controller;
    let sessionId = activeSessionId;

    try {
      if (!sessionId) {
        try {
          const created = await createSession(titleFromText(text), controller.signal);
          sessionId = created.id;
          setActiveSessionId(created.id);
          addOptimistic(created);
        } catch {
          // Sessions are optional in the contract — chat can proceed without one.
        }
      }

      await streamChat({
        sessionId,
        messages: history,
        signal: controller.signal,
        onToken: (token) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === pendingId
                ? { ...message, content: message.content + token }
                : message,
            ),
          );
        },
        onError: (message) => {
          setStreamError(message);
          setMessages((current) =>
            current.map((item) =>
              item.id === pendingId ? { ...item, failed: true, streaming: false } : item,
            ),
          );
        },
      });
    } catch (caught) {
      const aborted = caught instanceof DOMException && caught.name === "AbortError";
      if (!aborted) {
        const message =
          caught instanceof Error ? caught.message : "Saathi could not reply. Try again.";
        setStreamError(message);
        setMessages((current) =>
          current.map((item) =>
            item.id === pendingId ? { ...item, failed: true, streaming: false } : item,
          ),
        );
      }
    } finally {
      setStreaming(false);
      streamAbortRef.current = null;
      setMessages((current) =>
        current.map((item) =>
          item.id === pendingId ? { ...item, streaming: false } : item,
        ),
      );
      refreshSessions();
      textareaRef.current?.focus();
    }
  };

  const stopReply = (): void => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setStreaming(false);
    setMessages((current) =>
      current.map((item) => (item.streaming ? { ...item, streaming: false } : item)),
    );
  };

  const handleMic = async (): Promise<void> => {
    setVoiceError(null);

    if (recorder.state === "recording") {
      const blob = await recorder.stop();
      if (!blob) return;
      setVoiceBusy(true);
      try {
        const result = await transcribe(blob, { language: prefs.language });
        if (result.text.trim()) {
          setInput((current) =>
            current.trim() ? `${current.trim()} ${result.text.trim()}` : result.text.trim(),
          );
          setDraftHint(false);
          window.requestAnimationFrame(() => textareaRef.current?.focus());
        } else {
          setVoiceError("Saathi couldn't hear that. Please try again.");
        }
      } catch (caught) {
        setVoiceError(
          caught instanceof Error ? caught.message : "Could not transcribe your recording.",
        );
      } finally {
        setVoiceBusy(false);
      }
      return;
    }

    if (recorder.state === "error") recorder.cancel();
    await recorder.start();
  };

  const hasMessages = messages.length > 0;
  const micState = voiceBusy ? "processing" : recorder.state;

  return (
    <div className="animate-fade space-y-4">
      {/* --------------------------------------------------------- top header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-saathi-500 to-saathi-700 text-white shadow-[0_10px_28px_-14px_rgba(109,93,252,0.95)]">
            <MessageCircle className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-ink">Saathi</h1>
            <p className="text-xs text-ink-subtle" aria-live="polite">
              {streaming
                ? "Replying…"
                : hasMessages
                  ? "Conversation in progress"
                  : "Hindi & English voice companion"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            options={LANGUAGE_OPTIONS}
            value={prefs.language}
            onChange={(value) => setPref("language", value)}
            label="Reply language"
            size="sm"
            className="hidden w-52 sm:grid"
          />
          <Button variant="secondary" size="sm" onClick={newChat} aria-label="Start a new chat">
            <Plus className="size-4" aria-hidden="true" />
            New
          </Button>
        </div>
      </div>

      <div className="sm:hidden">
        <SegmentedControl
          options={LANGUAGE_OPTIONS}
          value={prefs.language}
          onChange={(value) => setPref("language", value)}
          label="Reply language"
          size="sm"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        {/* ------------------------------------------------------ session rail */}
        <aside className="hidden lg:block">
          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between px-1.5 pt-0.5">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-subtle">
                Conversations
              </h2>
              <button
                type="button"
                onClick={newChat}
                aria-label="New conversation"
                className="grid size-7 place-items-center rounded-lg text-ink-subtle transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[58vh] space-y-1 overflow-y-auto pr-0.5">
              {sessions.length === 0 ? (
                <p className="rounded-xl px-2 py-3 text-xs leading-relaxed text-ink-subtle">
                  No saved conversations yet. They appear here once Saathi replies.
                </p>
              ) : (
                sessions.map((session) => {
                  const active = session.id === activeSessionId;
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => openSession(session.id)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full rounded-xl px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 ${
                        active
                          ? "bg-saathi-500/15 text-saathi-100"
                          : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                      }`}
                    >
                      <span className="block truncate font-medium">
                        {session.title ?? "Untitled conversation"}
                      </span>
                      <span className="mt-0.5 block text-[0.65rem] text-ink-subtle">
                        {formatRelativeTime(session.updated_at ?? session.created_at)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Card>
        </aside>

        {/* ----------------------------------------------------- chat surface */}
        <div className="flex min-w-0 flex-col">
          {/* mobile session chips */}
          <div className="no-scrollbar -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 lg:hidden">
            <button
              type="button"
              onClick={newChat}
              className="shrink-0 rounded-full border border-saathi-500/40 bg-saathi-500/10 px-3 py-1.5 text-xs font-medium text-saathi-200 transition-colors hover:bg-saathi-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
            >
              + New chat
            </button>
            {sessions.slice(0, 8).map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => openSession(session.id)}
                className={`max-w-[11rem] shrink-0 truncate rounded-full border px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 ${
                  session.id === activeSessionId
                    ? "border-saathi-500/50 bg-saathi-500/15 text-saathi-100"
                    : "border-line bg-surface-2/60 text-ink-muted"
                }`}
              >
                {session.title ?? "Conversation"}
              </button>
            ))}
          </div>

          {/* messages */}
          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="Conversation with Saathi"
            className="min-h-[42vh] space-y-4 pb-2"
          >
            {sessionError ? (
              <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
                <p className="flex items-center gap-2 text-sm font-medium text-rose-200">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  {sessionError}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-3"
                  onClick={() => setReloadKey((value) => value + 1)}
                >
                  Retry
                </Button>
              </div>
            ) : null}

            {loadingMessages ? (
              <div className="space-y-3" aria-busy="true" aria-label="Loading conversation">
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className={`h-14 animate-pulse rounded-3xl border border-line bg-surface-2/50 ${
                      index % 2 === 0 ? "mr-auto w-2/3" : "ml-auto w-1/2"
                    }`}
                  />
                ))}
              </div>
            ) : null}

            {!loadingMessages && !hasMessages ? (
              <div className="rounded-3xl border border-dashed border-line-strong bg-surface-1/40 px-5 py-9 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-saathi-500/25 to-saathi-700/20 text-saathi-200">
                  <Sparkles className="size-6" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
                  Baat karte hain?
                </h2>
                <p className="mx-auto mt-1 max-w-xs text-sm leading-relaxed text-ink-muted">
                  Type, or hold the mic and speak — Saathi understands Hindi, English and everything
                  in between.
                </p>
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion.label}
                      type="button"
                      onClick={() => void send(suggestion.label)}
                      className="rounded-2xl border border-line bg-surface-2/60 px-3 py-2.5 text-left text-xs text-ink transition-colors hover:border-saathi-500/50 hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
                    >
                      <span className="block font-medium">{suggestion.label}</span>
                      <span className="mt-0.5 block text-[0.68rem] text-ink-subtle">
                        {suggestion.sublabel}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((message) => {
              const isAssistant = message.role === "assistant";
              const speaking = tts.speakingId === message.id;
              const loadingAudio = tts.loadingId === message.id;
              return (
                <ChatBubble
                  key={message.id}
                  role={message.role}
                  content={message.content}
                  streaming={message.streaming}
                  failed={message.failed}
                  timestamp={formatClock(message.createdAt)}
                  actions={
                    isAssistant && message.content && !message.streaming ? (
                      <button
                        type="button"
                        onClick={() =>
                          void tts.toggle(message.id, message.content, {
                            voice: prefs.voice,
                            speed: prefs.speed,
                          })
                        }
                        aria-label={speaking ? "Stop speaking" : "Read this reply aloud"}
                        aria-pressed={speaking}
                        className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[0.68rem] font-medium text-ink-subtle transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
                      >
                        {loadingAudio ? (
                          <Spinner size="sm" />
                        ) : speaking ? (
                          <VolumeX className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="size-3.5" aria-hidden="true" />
                        )}
                        {speaking ? "Stop" : "Listen"}
                      </button>
                    ) : null
                  }
                />
              );
            })}

            {messages.some((message) => message.failed) && !streaming ? (
              <p className="text-center text-xs text-rose-300">
                The last reply failed — Saathi may still be warming up. Try sending again.
              </p>
            ) : null}

            <div ref={endRef} />
          </div>

          {/*--------------------------------------------------------- composer */}
          <div className="sticky bottom-[calc(4.9rem+env(safe-area-inset-bottom))] z-20 md:bottom-4">
            {streamError ? (
              <div
                role="alert"
                className="mb-2 flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{streamError}</span>
                <button
                  type="button"
                  onClick={() => setStreamError(null)}
                  aria-label="Dismiss error"
                  className="rounded px-1 text-rose-200/80 hover:text-rose-100"
                >
                  ×
                </button>
              </div>
            ) : null}

            {voiceError ? (
              <div
                role="alert"
                className="mb-2 flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <Mic className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{voiceError}</span>
                <button
                  type="button"
                  onClick={() => setVoiceError(null)}
                  aria-label="Dismiss microphone error"
                  className="rounded px-1 text-rose-200/80 hover:text-rose-100"
                >
                  ×
                </button>
              </div>
            ) : null}

            {tts.error ? (
              <div
                role="alert"
                className="mb-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
              >
                {tts.error}
              </div>
            ) : null}

            <div className="rounded-3xl border border-line bg-surface-1/92 p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl">
              <div className="flex items-end gap-2">
                <MicButton
                  state={micState}
                  level={recorder.level}
                  size="md"
                  label={
                    recorder.state === "recording"
                      ? "Stop recording and transcribe"
                      : "Record a voice message"
                  }
                  disabled={streaming || loadingMessages}
                  onClick={() => void handleMic()}
                  className="shrink-0"
                />

                <label htmlFor="chat-input" className="sr-only">
                  Message Saathi
                </label>
                <textarea
                  id="chat-input"
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="Type in Hindi or English… / हिंदी या अंग्रेज़ी में लिखें"
                  enterKeyHint="send"
                  className="max-h-40 min-h-[2.75rem] flex-1 resize-none bg-transparent px-1 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none"
                />

                {streaming ? (
                  <Button
                    variant="danger"
                    size="icon"
                    onClick={stopReply}
                    aria-label="Stop Saathi's reply"
                    className="shrink-0"
                  >
                    <Square className="size-4 fill-current" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    onClick={() => void send()}
                    disabled={!input.trim() || loadingMessages}
                    aria-label="Send message"
                    className="shrink-0"
                  >
                    <ArrowUp className="size-5" aria-hidden="true" />
                  </Button>
                )}
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[0.66rem] text-ink-subtle">
                <span>
                  {draftHint
                    ? "Voice message ready — press send"
                    : recorder.state === "recording"
                      ? "Recording… tap the mic to transcribe"
                      : micState === "processing"
                        ? "Transcribing…"
                        : "Enter to send · Shift+Enter for a new line"}
                </span>
                <span className="shrink-0">
                  Reply: {prefs.language === "auto" ? "Auto" : languageLabel(prefs.language)}
                </span>
              </div>
            </div>

            <p className="mt-2 flex items-center justify-center gap-1.5 text-[0.66rem] text-ink-subtle">
              <Badge tone="neutral" className="border-transparent bg-transparent px-0 text-ink-subtle">
                <Link href="/settings" className="underline-offset-2 hover:underline">
                  Voice & speed
                </Link>
              </Badge>
              · Saathi can make mistakes — verify important answers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage(): React.JSX.Element {
  return (
    <Suspense fallback={<ChatFallback />}>
      <ChatView />
    </Suspense>
  );
}
