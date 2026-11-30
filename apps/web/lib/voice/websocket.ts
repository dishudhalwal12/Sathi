/**
 * Live voice transport — Person 1's `WS /ws/voice`.
 *
 * Responsibilities:
 *  • fetch a short-lived session ticket (falls back to the legacy
 *    `?patient_id=&city=` URL if the ticket endpoint is absent),
 *  • decode JSON frames + binary audio frames, keeping their pairing intact,
 *  • survive a socket drop with five fast reconnect attempts (~5s total),
 *  • make barge-in authoritative: `interrupt` stops playback client-side and
 *    drops every audio frame still in flight for the cancelled turn.
 *
 * The UI never talks to this class directly — it only sees `VoiceTransport`.
 */

import { ApiError, requestVoiceTicket, voiceSocketUrl } from "@/lib/api";
import type {
  ClientVoiceFrame,
  Language,
  ServerVoiceFrame,
  VoiceSessionTicket,
  VoiceStatus,
} from "@/lib/types";
import { detectLanguage } from "@/lib/utils";
import type {
  VoiceAudioChunk,
  VoiceConnectionState,
  VoiceTransport,
  VoiceTransportHandlers,
  VoiceTransportOptions,
} from "@/lib/voice/types";

const RECONNECT_DELAYS_MS = [0, 500, 1000, 1500, 2000] as const;
const STABLE_AFTER_MS = 30_000;

interface PendingAudio {
  turnId: string;
  seq: number;
  mime: string;
  final: boolean;
  textRef?: string;
  sampleRate?: number;
  channels?: number;
  drop: boolean;
}

function isMissingTicketEndpoint(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 404 || error.status === 405 || error.status === 501;
}

function normalizeLang(value: unknown): Language | null {
  if (value === "hi" || value === "en" || value === "hi-en") return value;
  if (typeof value === "string" && value) {
    const lowered = value.toLowerCase();
    if (lowered.startsWith("hi") && lowered.includes("en")) return "hi-en";
    if (lowered.startsWith("hi")) return "hi";
    if (lowered.startsWith("en")) return "en";
  }
  return null;
}

export class WebSocketVoiceTransport implements VoiceTransport {
  readonly kind = "websocket" as const;

  private readonly options: VoiceTransportOptions;
  private readonly handlers: VoiceTransportHandlers;

  private socket: WebSocket | null = null;
  private connectionPromise: Promise<void> | null = null;
  private closed = false;
  private openedOnce = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private stableTimer: number | null = null;
  private readonly outbox: ClientVoiceFrame[] = [];

  private pendingAudio: PendingAudio[] = [];
  private audioSeq = 0;
  private currentTurnId: string | null = null;
  private currentLang: Language = "hi-en";
  private dropAudio = false;

  constructor(options: VoiceTransportOptions, handlers: VoiceTransportHandlers) {
    this.options = options;
    this.handlers = handlers;
  }

  async connect(): Promise<void> {
    if (this.socket) return;
    if (this.connectionPromise) return this.connectionPromise;

    this.closed = false;
    this.handlers.onConnection?.("connecting");

    this.connectionPromise = (async () => {
      try {
        const url = await this.resolveUrl(false);
        await this.openSocket(url);
        this.openedOnce = true;
        this.reconnectAttempt = 0;
        this.dropAudio = false;
        this.scheduleStabilityReset();
        this.handlers.onConnection?.("open");
        this.flushOutbox();
      } catch (error) {
        this.forceClose();
        this.handlers.onConnection?.("closed");
        throw error;
      } finally {
        this.connectionPromise = null;
      }
    })();

    return this.connectionPromise;
  }

  sendText(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.sendFrame({ type: "text_input", text: trimmed });
  }

  sendAudio(audio: Blob): void {
    if (this.closed) return;
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.handlers.onError(
        "The voice connection dropped while you were speaking. Please try again, or type instead.",
      );
      return;
    }
    this.socket.send(audio);
  }

  startUtterance(sampleRate: number): void {
    this.sendFrame({
      type: "audio_start",
      format: "pcm16",
      sample_rate: Math.round(sampleRate),
      channels: 1,
    });
  }

  sendAudioFrame(pcm: ArrayBuffer): void {
    if (this.closed) return;
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      // The reconnect path starts a fresh turn; dropping a partial frame is
      // safer than delivering half an utterance.
      return;
    }
    this.socket.send(pcm);
  }

  commitUtterance(): void {
    this.sendFrame({ type: "audio_commit" });
  }

  cancelUtterance(): void {
    this.sendFrame({ type: "audio_cancel" });
  }

  interrupt(): void {
    this.dropAudio = true;
    this.pendingAudio = [];
    if (this.socket?.readyState === WebSocket.OPEN) {
      const frame: ClientVoiceFrame = { type: "interrupt" };
      if (this.currentTurnId) frame.turn_id = this.currentTurnId;
      this.socket.send(JSON.stringify(frame));
    }
  }

  close(): void {
    this.closed = true;
    this.clearTimers();

    const socket = this.socket;
    this.socket = null;

    if (socket) {
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: "end_call" } satisfies ClientVoiceFrame));
        } catch {
          /* socket already going away */
        }
      }
      try {
        socket.close(1000, "client_end");
      } catch {
        /* ignore */
      }
    }

    this.pendingAudio = [];
    this.handlers.onConnection?.("closed");
  }

  /* ------------------------------------------------------------------ open */

  private async resolveUrl(resume: boolean): Promise<string> {
    let ticket: VoiceSessionTicket | null = null;

    try {
      ticket = await requestVoiceTicket(this.options.patient.id, this.options.city);
    } catch (error) {
      // During integration the ticket endpoint may not exist yet; the PRD's
      // legacy `?patient_id=&city=` URL is still accepted by the socket.
      if (!isMissingTicketEndpoint(error)) throw error;
    }

    if (ticket?.ws_url) {
      const url = new URL(ticket.ws_url, window.location.href);
      if (ticket.ticket) url.searchParams.set("ticket", ticket.ticket);
      if (resume) url.searchParams.set("resume", "1");
      return url.toString();
    }

    const url = new URL(
      voiceSocketUrl(this.options.patient.id, this.options.city, ticket?.ticket),
    );
    if (resume) url.searchParams.set("resume", "1");
    return url.toString();
  }

  private openSocket(url: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      this.socket = socket;

      let settled = false;
      const cleanup = (): void => {
        socket.removeEventListener("open", onOpen);
        socket.removeEventListener("error", onBeforeOpenError);
        socket.removeEventListener("close", onBeforeOpenClose);
      };
      const onOpen = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        this.attach(socket);
        resolve();
      };
      const onBeforeOpenError = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new ApiError(
            "Could not reach Saathi's voice server. Check that the backend is running.",
            0,
            "VOICE_CONNECT_FAILED",
          ),
        );
      };
      const onBeforeOpenClose = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new ApiError(
            "Saathi's voice connection closed before it opened.",
            0,
            "VOICE_CONNECT_CLOSED",
          ),
        );
      };

      socket.addEventListener("open", onOpen);
      socket.addEventListener("error", onBeforeOpenError);
      socket.addEventListener("close", onBeforeOpenClose);
    });
  }

  private attach(socket: WebSocket): void {
    socket.addEventListener("message", (event) => this.handleMessage(socket, event));
    socket.addEventListener("close", () => this.handleClose(socket));
    socket.addEventListener("error", () => {
      /* a close event always follows; reconnect is handled there */
    });
  }

  /* --------------------------------------------------------------- receive */

  private handleMessage(socket: WebSocket, event: MessageEvent): void {
    if (this.socket !== socket) return;

    const data: unknown = event.data;
    if (typeof data === "string") {
      this.handleFrame(data);
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.deliverAudio(data);
      return;
    }
    if (typeof Blob !== "undefined" && data instanceof Blob) {
      void data.arrayBuffer().then((buffer) => this.deliverAudio(buffer));
    }
  }

  private handleFrame(raw: string): void {
    let frame: ServerVoiceFrame;
    try {
      frame = JSON.parse(raw) as ServerVoiceFrame;
    } catch {
      console.warn("[saathi-ws] ignored malformed frame");
      return;
    }
    if (!frame || typeof frame.type !== "string") return;

    switch (frame.type) {
      case "status": {
        const status: VoiceStatus = frame.state;
        if (status === "listening" || status === "thinking") this.dropAudio = false;
        this.handlers.onStatus(status);
        break;
      }
      case "user_transcript": {
        this.currentTurnId = frame.turn_id || this.currentTurnId;
        this.currentLang = normalizeLang(frame.lang) ?? detectLanguage(frame.text);
        this.dropAudio = false;
        this.handlers.onUserTranscript(frame.text, this.currentLang);
        break;
      }
      case "assistant_delta": {
        this.currentTurnId = frame.turn_id || this.currentTurnId;
        this.dropAudio = false;
        this.handlers.onAssistantDelta(frame.text, this.currentLang);
        break;
      }
      case "assistant_message": {
        this.currentTurnId = frame.turn_id || this.currentTurnId;
        this.currentLang = normalizeLang(frame.lang) ?? this.currentLang;
        this.handlers.onAssistantMessage(frame.text, this.currentLang);
        break;
      }
      case "audio_chunk": {
        this.currentTurnId = frame.turn_id || this.currentTurnId;
        if (this.pendingAudio.length > 32) this.pendingAudio.shift();
        const extended = frame as typeof frame & {
          sample_rate?: number;
          channels?: number;
        };
        this.pendingAudio.push({
          turnId: frame.turn_id || this.currentTurnId || "",
          seq: frame.seq,
          mime: frame.mime,
          final: frame.final,
          textRef: frame.text_ref,
          sampleRate: extended.sample_rate,
          channels: extended.channels,
          drop: this.dropAudio,
        });
        break;
      }
      case "audio_segment_end": {
        this.handlers.onAudioSegmentEnd?.(frame.turn_id || this.currentTurnId || "");
        break;
      }
      case "audio_end": {
        const turnId = frame.turn_id || this.currentTurnId || "";
        this.pendingAudio = this.pendingAudio.filter((entry) => entry.turnId !== turnId);
        this.handlers.onAudioEnd?.(turnId);
        break;
      }
      case "booking_confirmed": {
        this.handlers.onBookingConfirmed(frame.booking);
        break;
      }
      case "emergency": {
        this.handlers.onEmergency(frame.text, frame.dial ?? "108");
        break;
      }
      case "error": {
        this.handlers.onError(frame.message);
        break;
      }
      default:
        break;
    }
  }

  private deliverAudio(data: ArrayBuffer): void {
    const meta = this.pendingAudio.shift();
    const chunk: VoiceAudioChunk = {
      data,
      turnId: meta?.turnId ?? this.currentTurnId ?? "",
      seq: meta?.seq ?? ++this.audioSeq,
      mime: meta?.mime ?? "audio/wav",
      final: meta?.final ?? false,
      textRef: meta?.textRef,
      sampleRate: meta?.sampleRate,
      channels: meta?.channels,
    };
    if (meta?.drop || this.dropAudio) return;
    this.handlers.onAudioChunk?.(chunk);
  }

  /* ---------------------------------------------------------------- send */

  private sendFrame(frame: ClientVoiceFrame): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(frame));
      return;
    }
    if (!this.closed) {
      this.outbox.push(frame);
      return;
    }
    this.handlers.onError("Saathi's voice connection is not ready. Type your question instead.");
  }

  private flushOutbox(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    while (this.outbox.length > 0) {
      const frame = this.outbox.shift();
      if (frame) this.socket.send(JSON.stringify(frame));
    }
  }

  /* ----------------------------------------------------------- reconnect */

  private handleClose(socket: WebSocket): void {
    if (this.socket !== socket) return;
    this.socket = null;

    if (this.closed) {
      this.handlers.onConnection?.("closed");
      return;
    }
    if (!this.openedOnce) return;

    this.pendingAudio = [];
    this.handlers.onConnection?.("reconnecting");
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    if (this.reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
      this.closed = true;
      this.openedOnce = false;
      this.handlers.onConnection?.("closed");
      this.handlers.onError(
        "The voice connection was lost. Your transcript is safe — keep typing and it will reply.",
      );
      return;
    }

    const delay = RECONNECT_DELAYS_MS[this.reconnectAttempt] ?? 2000;
    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closed) return;

      void (async () => {
        try {
          const url = await this.resolveUrl(true);
          await this.openSocket(url);
          this.dropAudio = false;
          this.scheduleStabilityReset();
          this.handlers.onConnection?.("open");
          this.flushOutbox();
        } catch {
          this.scheduleReconnect();
        }
      })();
    }, delay);
  }

  private scheduleStabilityReset(): void {
    if (this.stableTimer !== null) window.clearTimeout(this.stableTimer);
    this.stableTimer = window.setTimeout(() => {
      this.stableTimer = null;
      this.reconnectAttempt = 0;
    }, STABLE_AFTER_MS);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.stableTimer !== null) {
      window.clearTimeout(this.stableTimer);
      this.stableTimer = null;
    }
  }

  private forceClose(): void {
    this.closed = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    }
  }
}

export type { VoiceConnectionState };
