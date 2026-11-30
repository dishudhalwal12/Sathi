"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Download,
  Gauge,
  Info,
  Monitor,
  Moon,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Sun,
  Trash2,
  Volume2,
  Waves,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { useHealth } from "@/hooks/useHealth";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import {
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  usePreferences,
  type LanguageHint,
} from "@/hooks/useSettings";
import { useTheme, type ThemeMode } from "@/hooks/useTheme";
import { useTts } from "@/hooks/useTts";
import { DEFAULT_API_BASE, getVoices, type HealthResponse, type Voice } from "@/lib/api";
import { clearAppData } from "@/lib/storage";
import { clamp, languageLabel } from "@/lib/utils";

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  icon: React.ReactNode;
}> = [
  { value: "dark", label: "Dark", icon: <Moon className="size-3.5" aria-hidden="true" /> },
  { value: "light", label: "Light", icon: <Sun className="size-3.5" aria-hidden="true" /> },
  { value: "system", label: "System", icon: <Monitor className="size-3.5" aria-hidden="true" /> },
];

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: LanguageHint;
  label: string;
  sublabel: string;
}> = [
  { value: "auto", label: "Auto", sublabel: "detect" },
  { value: "hi", label: "हिंदी", sublabel: "Hindi" },
  { value: "en", label: "English", sublabel: "English" },
];

const SAMPLE_TEXT: Record<LanguageHint, string> = {
  auto: "Namaste! Main Saathi hoon — aapka apna saathi.",
  hi: "Namaste! Main Saathi hoon — aapka apna saathi. Aaj kaisa din raha?",
  en: "Hi! I am Saathi, your voice companion. How can I help you today?",
};

export default function SettingsPage(): React.JSX.Element {
  const { prefs, setPref, reset, effectiveApiBase } = usePreferences();
  const { mode, setMode } = useTheme();
  const { health, state: healthState, refresh: refreshHealth } = useHealth({ pollMs: 30_000 });
  const tts = useTts();
  const { canInstall, installed, isIos, promptInstall } = useInstallPrompt();

  const [mounted, setMounted] = useState(false);
  const [apiInput, setApiInput] = useState("");
  const [savedFlash, setSavedFlash] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(true);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearedMessage, setClearedMessage] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    setApiInput(prefs.apiBase);
  }, [prefs.apiBase]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setVoicesLoading(true);
    setVoicesError(null);

    getVoices(controller.signal)
      .then((list) => {
        if (!cancelled) setVoices(list);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setVoicesError(caught instanceof Error ? caught.message : "Could not load voices.");
      })
      .finally(() => {
        if (!cancelled) setVoicesLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [prefs.apiBase]);

  const saveApiBase = useCallback(() => {
    setPref("apiBase", apiInput.trim());
    setSavedFlash(true);
    setTestResult(null);
    window.setTimeout(() => setSavedFlash(false), 1800);
  }, [apiInput, setPref]);

  const testConnection = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    const base = (apiInput.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6_000);
    try {
      const response = await fetch(`${base}/api/health`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`The server answered with ${response.status}.`);
      const data = (await response.json()) as HealthResponse;
      const stt = data.models_ready?.stt ? "ready" : "loading";
      const ttsReady = data.models_ready?.tts ? "ready" : "loading";
      setTestResult({
        ok: true,
        message: `Connected — status “${data.status ?? "ok"}” · STT ${stt} · TTS ${ttsReady}`,
      });
      refreshHealth();
    } catch (caught) {
      const message =
        caught instanceof DOMException && caught.name === "AbortError"
          ? "Connection timed out after 6 seconds."
          : caught instanceof Error
            ? caught.message
            : "Could not reach that server.";
      setTestResult({ ok: false, message });
    } finally {
      window.clearTimeout(timer);
      setTesting(false);
    }
  }, [apiInput, refreshHealth]);

  const handleClearData = useCallback(async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    const cleared = await clearAppData();
    reset();
    setMode("dark");
    setConfirmClear(false);
    setClearedMessage(
      cleared.length > 0
        ? `Cleared ${cleared.length} local key${cleared.length === 1 ? "" : "s"} and the offline cache.`
        : "Local data was already empty. Offline cache cleared.",
    );
  }, [confirmClear, reset, setMode]);

  const previewVoice = (): void => {
    void tts.toggle("settings-preview", SAMPLE_TEXT[prefs.language], {
      voice: prefs.voice,
      speed: prefs.speed,
    });
  };

  const isPreviewing = tts.speakingId === "settings-preview";
  const isPreviewLoading = tts.loadingId === "settings-preview";
  const voiceIsKnown = voices.some((voice) => voice.id === prefs.voice);

  return (
    <div className="animate-fade mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            href="/"
            className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Back home
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Settings</h1>
          <p className="text-sm text-ink-muted" lang="hi">
            सेटिंग्स — connection, voice aur appearance
          </p>
        </div>
        <Badge tone={healthState === "online" ? "success" : healthState === "loading" ? "neutral" : "warning"} dot>
          {healthState === "online"
            ? "Backend online"
            : healthState === "loading"
              ? "Checking"
              : healthState === "degraded"
                ? "Warming up"
                : "Offline"}
        </Badge>
      </div>

      {/* ------------------------------------------------------------ server */}
      <Card>
        <CardHeader
          icon={<Server className="size-4" aria-hidden="true" />}
          title="Backend connection"
          description="Where the Saathi API lives. Leave empty for the default local server."
        />
        <div className="space-y-3">
          <label htmlFor="api-base" className="block text-xs font-medium text-ink-muted">
            API base URL
            {mounted ? (
              <span className="ml-2 font-normal text-ink-subtle">active: {effectiveApiBase}</span>
            ) : null}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="api-base"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={apiInput}
              onChange={(event) => setApiInput(event.target.value)}
              placeholder={DEFAULT_API_BASE}
              className="h-11 flex-1 rounded-2xl border border-line-strong bg-surface-2/70 px-4 font-mono text-sm text-ink placeholder:text-ink-subtle focus:border-saathi-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
            />
            <div className="flex gap-2">
              <Button onClick={saveApiBase} aria-label="Save API base URL">
                {savedFlash ? <Check className="size-4" aria-hidden="true" /> : null}
                {savedFlash ? "Saved" : "Save"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void testConnection()}
                loading={testing}
                aria-label="Test the backend connection"
              >
                Test
              </Button>
            </div>
          </div>

          {testResult ? (
            <p
              role="status"
              className={`rounded-xl border px-3 py-2 text-xs ${
                testResult.ok
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 light:text-emerald-700"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300 light:text-rose-700"
              }`}
            >
              {testResult.message}
            </p>
          ) : null}

          {voicesError ? (
            <p className="text-xs text-ink-subtle">
              Voice list unavailable — {voicesError} The default voice will be used.
            </p>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2">
              <p className="text-[0.66rem] uppercase tracking-[0.12em] text-ink-subtle">STT</p>
              <p className="mt-0.5 truncate font-mono text-xs text-ink">
                {health?.stt_model ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2">
              <p className="text-[0.66rem] uppercase tracking-[0.12em] text-ink-subtle">TTS</p>
              <p className="mt-0.5 truncate font-mono text-xs text-ink">
                {health?.tts_engine ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2">
              <p className="text-[0.66rem] uppercase tracking-[0.12em] text-ink-subtle">LLM</p>
              <p className="mt-0.5 truncate font-mono text-xs text-ink">
                {health?.llm_configured ? "configured" : "not configured"}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* ------------------------------------------------------------- voice */}
      <Card>
        <CardHeader
          icon={<Volume2 className="size-4" aria-hidden="true" />}
          title="Voice & speech"
          description="Pick the voice Saathi speaks with and how fast it talks."
        />
        <div className="space-y-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="voice-select" className="text-xs font-medium text-ink-muted">
                Voice
              </label>
              {voicesLoading ? <Spinner size="sm" /> : null}
            </div>
            <select
              id="voice-select"
              value={prefs.voice}
              onChange={(event) => setPref("voice", event.target.value)}
              className="h-11 w-full appearance-none rounded-2xl border border-line-strong bg-surface-2/70 px-4 text-sm text-ink focus:border-saathi-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400"
            >
              <option value="default">Default voice (server)</option>
              {!voiceIsKnown && prefs.voice !== "default" ? (
                <option value={prefs.voice}>{prefs.voice}</option>
              ) : null}
              {voices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.name} · {languageLabel(voice.lang)}
                  {voice.gender ? ` · ${voice.gender}` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="speed" className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                <Gauge className="size-3.5" aria-hidden="true" />
                Speech speed
              </label>
              <span className="rounded-lg bg-surface-2 px-2 py-0.5 font-mono text-xs text-saathi-200 light:text-saathi-700">
                {prefs.speed.toFixed(2)}×
              </span>
            </div>
            <input
              id="speed"
              type="range"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={SPEED_STEP}
              value={prefs.speed}
              onChange={(event) =>
                setPref("speed", clamp(Number(event.target.value), SPEED_MIN, SPEED_MAX))
              }
              aria-valuemin={SPEED_MIN}
              aria-valuemax={SPEED_MAX}
              aria-valuenow={prefs.speed}
              aria-valuetext={`${prefs.speed.toFixed(2)} times normal speed`}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-3 accent-saathi-500"
            />
            <div className="mt-1 flex justify-between text-[0.66rem] text-ink-subtle">
              <span>Slower</span>
              <span>Natural</span>
              <span>Faster</span>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-ink-muted">Default language</p>
            <SegmentedControl
              options={LANGUAGE_OPTIONS}
              value={prefs.language}
              onChange={(value) => setPref("language", value)}
              label="Default language"
              size="sm"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={previewVoice}
              loading={isPreviewLoading}
              aria-label={isPreviewing ? "Stop the voice preview" : "Preview the selected voice"}
            >
              <Volume2 className="size-4" aria-hidden="true" />
              {isPreviewing ? "Stop preview" : "Preview voice"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setPref("voice", "default");
                setPref("speed", 1);
              }}
              aria-label="Reset voice settings"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Reset
            </Button>
          </div>
          {tts.error ? <p className="text-xs text-rose-300">{tts.error}</p> : null}
        </div>
      </Card>

      {/* -------------------------------------------------------- appearance */}
      <Card>
        <CardHeader
          icon={<SlidersHorizontal className="size-4" aria-hidden="true" />}
          title="Appearance"
          description="Saathi defaults to a dark, low-light theme."
        />
        <SegmentedControl
          options={THEME_OPTIONS}
          value={mode}
          onChange={setMode}
          label="Colour theme"
        />
        <p className="mt-3 text-xs text-ink-subtle">
          {mode === "system"
            ? "Following your device's light/dark setting."
            : mode === "dark"
              ? "Deep violet dark theme."
              : "Bright light theme."}
        </p>
      </Card>

      {/* ----------------------------------------------------------- install */}
      {canInstall || installed || isIos ? (
        <Card>
          <CardHeader
            icon={<Download className="size-4" aria-hidden="true" />}
            title="Install app"
            description="Add Saathi to your home screen for a full-screen, offline-ready experience."
          />
          {installed ? (
            <Badge tone="success" dot>
              Installed on this device
            </Badge>
          ) : canInstall ? (
            <Button onClick={() => void promptInstall()} aria-label="Install Saathi">
              <Download className="size-4" aria-hidden="true" />
              Install Saathi
            </Button>
          ) : (
            <p className="text-sm leading-relaxed text-ink-muted">
              On iPhone: tap <strong className="text-ink">Share</strong> in Safari, then{" "}
              <strong className="text-ink">Add to Home Screen</strong>.
            </p>
          )}
        </Card>
      ) : null}

      {/* -------------------------------------------------------------- data */}
      <Card>
        <CardHeader
          icon={<Trash2 className="size-4" aria-hidden="true" />}
          title="Local data & privacy"
          description="Preferences, cached screens and offline assets live on this device only."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={confirmClear ? "danger" : "secondary"}
            onClick={() => void handleClearData()}
            aria-label={confirmClear ? "Confirm clearing local data" : "Clear local data"}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            {confirmClear ? "Confirm clear?" : "Clear local data"}
          </Button>
          {confirmClear ? (
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
          ) : null}
        </div>
        {clearedMessage ? (
          <p role="status" className="mt-3 text-xs text-emerald-300 light:text-emerald-700">
            {clearedMessage}
          </p>
        ) : (
          <p className="mt-3 text-xs leading-relaxed text-ink-subtle">
            Clearing removes your API base URL, voice, speed, language and theme, plus the service
            worker cache. Conversations stay on the server.
          </p>
        )}
      </Card>

      {/* ------------------------------------------------------------- about */}
      <Card className="text-xs text-ink-subtle">
        <CardHeader
          icon={<Info className="size-4" aria-hidden="true" />}
          title="About Saathi"
          description="Bilingual voice companion · Next.js PWA"
        />
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-line bg-surface-2/50 px-3 py-2">
            <dt>Version</dt>
            <dd className="font-mono text-ink">0.1.0</dd>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-line bg-surface-2/50 px-3 py-2">
            <dt>Model stack</dt>
            <dd className="truncate font-mono text-ink">
              {health?.stt_model ?? "whisper"} + {health?.tts_engine ?? "tts"}
            </dd>
          </div>
        </dl>
        <p className="mt-3 flex items-center gap-1.5">
          <Waves className="size-3.5" aria-hidden="true" />
          Powered by a local FastAPI backend — nothing leaves your network.
        </p>
      </Card>
    </div>
  );
}
