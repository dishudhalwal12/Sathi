/**
 * Phase 1 voice transport: a deterministic, in-browser receptionist.
 *
 * It emits the same callback sequence a real socket will emit — status,
 * patient transcript, streamed assistant text, booking, emergency — with small
 * delays so the orb, transcript and booking card are exercised exactly as they
 * will be against Person 1's backend.
 */

import { MockReceptionist, type ReceptionistReply } from "@/lib/mock/receptionist";
import { detectLanguage } from "@/lib/utils";
import type { Language } from "@/lib/types";
import type { VoiceTransport, VoiceTransportHandlers, VoiceTransportOptions } from "@/lib/voice/types";

const THINK_MS = 650;
const WORD_MS = 28;
const BETWEEN_MESSAGES_MS = 320;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class MockVoiceTransport implements VoiceTransport {
  readonly kind = "mock" as const;

  private readonly receptionist: MockReceptionist;
  private readonly handlers: VoiceTransportHandlers;
  private runId = 0;
  private closed = false;

  constructor(options: VoiceTransportOptions, handlers: VoiceTransportHandlers) {
    this.receptionist = new MockReceptionist({
      full_name: options.patient.full_name,
      last_city: options.patient.last_city,
    });
    this.handlers = handlers;
  }

  async connect(): Promise<void> {
    if (this.closed) return;
    this.handlers.onConnection?.("connecting");
    const run = ++this.runId;
    const greeting = this.receptionist.greeting();
    this.handlers.onConnection?.("open");
    this.handlers.onStatus("speaking");
    await this.stream(greeting.text, greeting.lang, run);
    await wait(700);
    if (run === this.runId && !this.closed) this.handlers.onStatus("idle");
  }

  sendText(text: string): void {
    const trimmed = text.trim();
    if (!trimmed || this.closed) return;

    const run = ++this.runId;
    const lang = detectLanguage(trimmed);
    this.handlers.onUserTranscript(trimmed, lang);
    this.handlers.onStatus("thinking");

    const reply = this.receptionist.respond(trimmed);
    void this.play(reply, run);
  }

  sendAudio(_audio: Blob): void {
    // The mock is a text-first demo; the microphone path is live-only.
  }

  startUtterance(_sampleRate: number): void {
    /* live-only */
  }

  sendAudioFrame(_pcm: ArrayBuffer): void {
    /* live-only */
  }

  commitUtterance(): void {
    /* live-only */
  }

  cancelUtterance(): void {
    /* live-only */
  }

  interrupt(): void {
    this.runId += 1;
    if (!this.closed) this.handlers.onStatus("idle");
  }

  close(): void {
    this.closed = true;
    this.runId += 1;
    this.handlers.onConnection?.("closed");
  }

  private async play(reply: ReceptionistReply, run: number): Promise<void> {
    await wait(THINK_MS);
    if (run !== this.runId || this.closed) return;

    if (reply.emergency) {
      this.handlers.onEmergency(reply.emergency.text, reply.emergency.dial);
    }

    for (const message of reply.messages) {
      if (run !== this.runId || this.closed) return;
      this.handlers.onStatus("speaking");
      await this.stream(message, reply.lang, run);
      await wait(BETWEEN_MESSAGES_MS);
    }

    if (reply.booking && run === this.runId && !this.closed) {
      this.handlers.onBookingConfirmed(reply.booking);
    }

    await wait(900);
    if (run === this.runId && !this.closed) this.handlers.onStatus("idle");
  }

  private async stream(text: string, lang: Language, run: number): Promise<void> {
    const pieces = text.split(/(\s+)/).filter(Boolean);
    let acc = "";
    for (const piece of pieces) {
      if (run !== this.runId || this.closed) return;
      acc += piece;
      this.handlers.onAssistantDelta(acc, lang);
      await wait(WORD_MS);
    }
    if (run !== this.runId || this.closed) return;
    this.handlers.onAssistantMessage(text, lang);
  }
}
