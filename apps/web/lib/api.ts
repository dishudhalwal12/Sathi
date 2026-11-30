/**
 * Typed API client for the Saathi backend.
 *
 * The backend is a separate FastAPI service (default http://localhost:8000).
 * Nothing here throws at import time, and every call is abortable so the UI can
 * keep working while the backend is offline or still warming up models.
 */

import { readStoredString, STORAGE_KEYS } from "@/lib/storage";

export const DEFAULT_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

/* -------------------------------------------------------------------------- */
/*  Types (mirroring the backend contract)                                    */
/* -------------------------------------------------------------------------- */

export interface HealthResponse {
  status: string;
  stt_model: string | null;
  tts_engine: string | null;
  llm_configured: boolean;
  models_ready: { stt: boolean; tts: boolean };
}

export interface Voice {
  id: string;
  name: string;
  lang: string;
  gender?: string | null;
}

export interface AppConfig {
  app_name?: string;
  tts_engine?: string;
  voices?: Voice[];
  stt_model?: string | null;
  llm_model?: string | null;
}

export interface Session {
  id: string;
  title: string | null;
  created_at: string | null;
  updated_at: string | null;
  message_count: number | null;
}

export type ChatRole = "user" | "assistant" | "system";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface SttResponse {
  text: string;
  language: string | null;
  duration: number | null;
}

export type ChatStreamEvent =
  | { type: "token"; text: string }
  | { type: "done" }
  | { type: "error"; message?: string };

export interface SynthesizeOptions {
  voice?: string;
  speed?: number;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/* -------------------------------------------------------------------------- */
/*  Base URL                                                                  */
/* -------------------------------------------------------------------------- */

/** Backend base URL: user override from settings → build-time env → default. */
export function getApiBase(): string {
  const override = readStoredString(STORAGE_KEYS.apiBase);
  const base = override?.trim() ? override.trim() : DEFAULT_API_BASE;
  return base.replace(/\/+$/, "");
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${getApiBase()}${normalized}`;
}

/* -------------------------------------------------------------------------- */
/*  Low level helpers                                                         */
/* -------------------------------------------------------------------------- */

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

async function errorFromResponse(res: Response): Promise<ApiError> {
  let detail = "";
  try {
    const text = await res.text();
    try {
      const parsed = JSON.parse(text) as { detail?: unknown; message?: unknown; error?: unknown };
      const raw = parsed.detail ?? parsed.message ?? parsed.error ?? text;
      detail = typeof raw === "string" ? raw : JSON.stringify(raw);
    } catch {
      detail = text;
    }
  } catch {
    /* body unreadable */
  }
  detail = detail.trim().slice(0, 300);
  const fallback =
    res.status === 503
      ? "Saathi's models are still waking up. Try again in a moment."
      : `Request failed (${res.status})`;
  return new ApiError(detail || fallback, res.status);
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = 12_000, signal: externalSignal, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = (): void => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort);

  try {
    const res = await fetch(apiUrl(path), {
      ...rest,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(headers ?? {}),
      },
    });
    if (!res.ok) throw await errorFromResponse(res);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      if (externalSignal?.aborted) throw error;
      throw new ApiError(
        `Saathi did not answer in time (${Math.round(timeoutMs / 1000)}s).`,
        0,
      );
    }
    throw new ApiError(
      error instanceof Error
        ? `Cannot reach Saathi's server. ${error.message}`
        : "Cannot reach Saathi's server.",
      0,
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/* -------------------------------------------------------------------------- */
/*  Endpoints                                                                 */
/* -------------------------------------------------------------------------- */

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health", { timeoutMs: 6_000, signal });
}

export function getConfig(signal?: AbortSignal): Promise<AppConfig> {
  return request<AppConfig>("/api/config", { timeoutMs: 6_000, signal });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function normalizeSession(raw: unknown): Session | null {
  const record = asRecord(raw);
  const id = record.id ?? record.session_id ?? record.uuid;
  if (typeof id !== "string" && typeof id !== "number") return null;
  const title = record.title ?? record.name ?? record.summary;
  const count = record.message_count ?? record.messages_count ?? record.num_messages;
  return {
    id: String(id),
    title: typeof title === "string" && title.trim() ? title.trim() : null,
    created_at: typeof record.created_at === "string" ? record.created_at : null,
    updated_at:
      typeof record.updated_at === "string"
        ? record.updated_at
        : typeof record.created_at === "string"
          ? record.created_at
          : null,
    message_count: typeof count === "number" ? count : null,
  };
}

export async function listSessions(signal?: AbortSignal): Promise<Session[]> {
  const data = await request<unknown>("/api/sessions", { timeoutMs: 8_000, signal });
  const list = Array.isArray(data)
    ? data
    : (asRecord(data).sessions as unknown[] | undefined) ??
      (asRecord(data).items as unknown[] | undefined) ??
      [];
  return list
    .map(normalizeSession)
    .filter((session): session is Session => session !== null)
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
}

export async function createSession(
  title?: string,
  signal?: AbortSignal,
): Promise<Session> {
  const data = await request<unknown>("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(title ? { title } : {}),
    timeoutMs: 10_000,
    signal,
  });
  const normalized = normalizeSession(data) ?? normalizeSession(asRecord(data).session);
  if (!normalized) throw new ApiError("The server did not return a session id.", 0);
  return normalized;
}

export async function getSessionMessages(
  sessionId: string,
  signal?: AbortSignal,
): Promise<ChatMessage[]> {
  const data = await request<unknown>(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
    timeoutMs: 10_000,
    signal,
  });
  const list = Array.isArray(data)
    ? data
    : (asRecord(data).messages as unknown[] | undefined) ?? [];
  return list
    .map((raw) => {
      const record = asRecord(raw);
      const role = record.role;
      const content = record.content ?? record.text ?? record.message;
      if (typeof content !== "string" || !content.trim()) return null;
      const validRole: ChatRole =
        role === "assistant" || role === "system" ? role : "user";
      return { role: validRole, content } satisfies ChatMessage;
    })
    .filter((message): message is ChatMessage => message !== null);
}

export async function transcribe(
  audio: Blob,
  options: { language?: string; signal?: AbortSignal } = {},
): Promise<SttResponse> {
  const form = new FormData();
  const filename = audio.type.includes("wav") ? "recording.wav" : "recording.webm";
  form.append("audio", audio, filename);
  if (options.language && options.language !== "auto") {
    form.append("language", options.language);
  }
  const data = await request<unknown>("/api/stt", {
    method: "POST",
    body: form,
    timeoutMs: 90_000,
    signal: options.signal,
  });
  const record = asRecord(data);
  const text = record.text;
  if (typeof text !== "string") throw new ApiError("No transcript came back.", 0);
  return {
    text,
    language: typeof record.language === "string" ? record.language : null,
    duration: typeof record.duration === "number" ? record.duration : null,
  };
}

export async function getVoices(signal?: AbortSignal): Promise<Voice[]> {
  const data = await request<unknown>("/api/tts/voices", { timeoutMs: 8_000, signal });
  const list = Array.isArray(data)
    ? data
    : (asRecord(data).voices as unknown[] | undefined) ?? [];
  return list
    .map((raw): Voice | null => {
      const record = asRecord(raw);
      const id = record.id ?? record.voice_id ?? record.name;
      if (typeof id !== "string") return null;
      return {
        id,
        name: typeof record.name === "string" ? record.name : id,
        lang: typeof record.lang === "string" ? record.lang : "auto",
        gender: typeof record.gender === "string" ? record.gender : null,
      };
    })
    .filter((voice): voice is Voice => voice !== null);
}

/** Fetch synthesized speech as an audio Blob (usually audio/wav). */
export async function synthesize(
  text: string,
  options: SynthesizeOptions = {},
): Promise<Blob> {
  const { signal, voice, speed } = options;
  let res: Response;
  try {
    res = await fetch(apiUrl("/api/tts"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "audio/wav, audio/*" },
      body: JSON.stringify({
        text,
        ...(voice && voice !== "default" ? { voice } : {}),
        ...(typeof speed === "number" ? { speed } : {}),
      }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Cannot reach Saathi's voice server.", 0);
  }
  if (!res.ok) throw await errorFromResponse(res);
  const blob = await res.blob();
  if (blob.size === 0) throw new ApiError("Saathi returned an empty voice clip.", 0);
  return blob;
}

/* -------------------------------------------------------------------------- */
/*  Server-sent events (chat streaming)                                       */
/* -------------------------------------------------------------------------- */

export interface StreamChatOptions {
  sessionId?: string | null;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onToken: (text: string) => void;
  onDone?: () => void;
  onError?: (message: string) => void;
}

/**
 * POST /api/chat and consume the SSE response.
 * The backend contract is: `data: {"type":"token","text":...}`, `{"type":"done"}`
 * and `{"type":"error","message":...}`. Plain-text data lines and `[DONE]`
 * sentinels are tolerated as well.
 */
export async function streamChat(options: StreamChatOptions): Promise<void> {
  const { sessionId, messages, signal, onToken, onDone, onError } = options;

  let res: Response;
  try {
    res = await fetch(apiUrl("/api/chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        ...(sessionId ? { session_id: sessionId } : {}),
        messages,
      }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Cannot reach Saathi's server.", 0);
  }

  if (!res.ok) throw await errorFromResponse(res);
  if (!res.body) throw new ApiError("Streaming is not supported in this browser.", 0);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  let failed = false;

  const handleBlock = (block: string): void => {
    if (!block.trim()) return;
    const dataLines: string[] = [];
    for (const rawLine of block.split("\n")) {
      const line = rawLine.trimEnd();
      if (!line || line.startsWith(":") || line.startsWith("event:")) continue;
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") return;

    let event: unknown;
    try {
      event = JSON.parse(payload);
    } catch {
      onToken(payload);
      return;
    }

    const record = asRecord(event);
    const type = record.type;
    if (type === "token") {
      const text = record.text ?? record.content;
      if (typeof text === "string" && text.length > 0) onToken(text);
    } else if (type === "done" || type === "end") {
      finished = true;
      onDone?.();
    } else if (type === "error") {
      finished = true;
      failed = true;
      const message =
        typeof record.message === "string" ? record.message : "The model ran into a problem.";
      onError?.(message);
    } else if (typeof record.text === "string") {
      onToken(record.text);
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let index = buffer.indexOf("\n\n");
      while (index !== -1) {
        handleBlock(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
        index = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, "\n");
    if (buffer.trim()) handleBlock(buffer);
  } finally {
    reader.releaseLock();
  }

  if (!finished) onDone?.();
  if (failed) {
    /* onError already fired */
  }
}
