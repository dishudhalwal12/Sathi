/**
 * Playback for streamed TTS, with two paths:
 *
 *  • MP3/Edge — appended to a MediaSource `audio/mpeg` SourceBuffer as the
 *    fragments arrive, so the caller hears Saathi while the sentence is still
 *    being synthesized. This is where the low time-to-first-audio comes from.
 *  • WAV/PCM — decoded and scheduled on a single AudioContext. Sentences are
 *    queued at `max(now, nextStart)` so they join without gaps.
 *
 * Autoplay policy: `resume()` is called from the orb/login gesture before the
 * call starts. Muting stops and drops queued audio; the transcript continues.
 * Barge-in calls `clear()`, which also drops fragments still in flight.
 */

import type { VoiceAudioChunk } from "@/lib/voice/types";

type MediaSourceCtor = typeof MediaSource;

function mediaSourceCtor(): MediaSourceCtor | null {
  if (typeof window === "undefined") return null;
  return (
    window.MediaSource ??
    (window as typeof window & { webkitMediaSource?: MediaSourceCtor }).webkitMediaSource ??
    null
  );
}

export class VoiceAudioPlayer {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private nextStartAt = 0;
  private muted = false;
  private closing = false;
  /** Bumped by clear()/close() so an in-flight decode cannot play after barge-in. */
  private generation = 0;
  private pendingDecodes = 0;
  private readonly drainWaiters = new Set<() => void>();

  /* Edge's progressive MP3 path. */
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaSource | null = null;
  private sourceBuffer: SourceBuffer | null = null;
  private mediaUrl: string | null = null;
  private mseQueue: ArrayBuffer[] = [];
  private mseSupported: boolean | null = null;
  private mseFinished = false;
  /* Fallback for browsers without MSE/MP3: buffer a segment and decode it. */
  private mp3Fallback: ArrayBuffer[] = [];

  get isMuted(): boolean {
    return this.muted;
  }

  /** True while audio is queued, decoding, or actually playing. */
  isPlaying(): boolean {
    if (this.audioEl && this.mediaSource) {
      if (this.mseQueue.length > 0 || this.sourceBuffer?.updating) return true;
      if (!this.mseFinished) return true;
      return !this.audioEl.ended;
    }
    return this.pendingDecodes > 0 || this.sources.size > 0 || this.mp3Fallback.length > 0;
  }

  /** Resolves once the last scheduled fragment/clip has finished playing. */
  whenDrained(): Promise<void> {
    if (!this.isPlaying()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.drainWaiters.add(resolve);
    });
  }

  private settleIfDrained(): void {
    if (this.isPlaying()) return;
    const waiters = [...this.drainWaiters];
    this.drainWaiters.clear();
    for (const resolve of waiters) resolve();
  }

  setMuted(next: boolean): void {
    this.muted = next;
    if (this.gain) this.gain.gain.value = next ? 0 : 1;
    if (this.audioEl) this.audioEl.muted = next;
    if (next) this.clear();
  }

  /** Must run inside a user gesture the first time (autoplay policy). */
  async resume(): Promise<void> {
    const context = await this.ensureContext();
    if (context.state === "suspended") await context.resume();
    if (this.audioEl) await this.audioEl.play().catch(() => undefined);
  }

  async enqueue(chunk: VoiceAudioChunk): Promise<void> {
    if (this.muted || this.closing) return;
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("debug")
    ) {
      console.info(`[saathi] audio mime=${chunk.mime} mse=${this.supportsMse()}`);
    }

    if (chunk.mime === "audio/mpeg") {
      if (this.supportsMse()) {
        if (this.mseFinished) this.resetMse();
        this.startMseIfNeeded();
        this.mseQueue.push(chunk.data.slice(0));
        this.flushMse();
      } else {
        // No MSE: collect one sentence, then decode the complete MP3.
        this.mp3Fallback.push(chunk.data.slice(0));
      }
      this.settleIfDrained();
      return;
    }

    this.pendingDecodes += 1;
    try {
      const generation = this.generation;
      const context = await this.ensureContext();
      if (context.state === "suspended") await context.resume().catch(() => undefined);
      if (this.muted || this.closing) return;

      const buffer =
        chunk.mime === "audio/pcm"
          ? this.pcmToBuffer(context, chunk)
          : await context.decodeAudioData(chunk.data.slice(0));

      if (this.muted || this.closing || generation !== this.generation) return;
      this.scheduleBuffer(context, buffer);
    } finally {
      this.pendingDecodes -= 1;
      this.settleIfDrained();
    }
  }

  /** A sentence/clip ended. Used only by the non-MSE MP3 fallback. */
  endSegment(): void {
    if (this.mp3Fallback.length === 0) return;
    const merged = this.concat(this.mp3Fallback);
    this.mp3Fallback = [];
    this.pendingDecodes += 1;
    void (async () => {
      try {
        const context = await this.ensureContext();
        const buffer = await context.decodeAudioData(merged);
        if (this.muted || this.closing) return;
        this.scheduleBuffer(context, buffer);
      } catch {
        /* a malformed segment is dropped; the next one still plays */
      } finally {
        this.pendingDecodes -= 1;
        this.settleIfDrained();
      }
    })();
  }

  /** All sentences for this turn are sent; let the browser finish the stream. */
  finish(): void {
    if (!this.mediaSource || !this.sourceBuffer) return;
    this.mseFinished = true;
    this.tryEndStream();
    this.settleIfDrained();
  }

  /** Barge-in / mute: stop everything already scheduled. */
  clear(): void {
    this.generation += 1;
    for (const source of this.sources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        /* already ended */
      }
    }
    this.sources.clear();
    this.nextStartAt = 0;

    this.mp3Fallback = [];
    this.mseQueue = [];
    this.resetMse();
    this.settleIfDrained();
  }

  close(): void {
    this.closing = true;
    this.clear();
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        /* ignore */
      }
      this.gain = null;
    }
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
  }

  /* ------------------------------------------------------------------ MSE */

  private supportsMse(): boolean {
    if (this.mseSupported !== null) return this.mseSupported;
    const Ctor = mediaSourceCtor();
    this.mseSupported = Boolean(
      Ctor && Ctor.isTypeSupported && Ctor.isTypeSupported("audio/mpeg"),
    );
    return this.mseSupported;
  }

  private startMseIfNeeded(): void {
    if (this.mediaSource || !this.supportsMse()) return;
    const Ctor = mediaSourceCtor();
    if (!Ctor) return;

    const mediaSource = new Ctor();
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.muted;
    const url = URL.createObjectURL(mediaSource);
    audio.src = url;
    this.audioEl = audio;
    this.mediaSource = mediaSource;
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("debug")
    ) {
      console.info("[saathi] mse start");
    }
    this.mediaUrl = url;
    this.mseFinished = false;
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("debug")
    ) {
      (window as typeof window & { __saathiAudio?: HTMLAudioElement }).__saathiAudio = audio;
    }

    audio.addEventListener("ended", () => this.settleIfDrained());
    audio.addEventListener("pause", () => this.settleIfDrained());
    audio.addEventListener("error", () => {
      this.resetMse();
      this.settleIfDrained();
    });
    mediaSource.addEventListener("sourceopen", () => {
      if (this.mediaSource !== mediaSource) return;
      try {
        const buffer = mediaSource.addSourceBuffer("audio/mpeg");
        buffer.mode = "sequence";
        buffer.addEventListener("updateend", () => {
          this.tryEndStream();
          this.flushMse();
          this.settleIfDrained();
        });
        this.sourceBuffer = buffer;
        this.flushMse();
      } catch {
        /* fall through: the next chunk uses the decode path */
        this.mseSupported = false;
        this.resetMse();
      }
    });

    void audio.play().catch(() => undefined);
  }

  private flushMse(): void {
    const buffer = this.sourceBuffer;
    if (!buffer || buffer.updating || this.mseQueue.length === 0) {
      this.tryEndStream();
      return;
    }
    const next = this.mseQueue.shift();
    if (!next) return;
    try {
      buffer.appendBuffer(next);
    } catch {
      this.mseQueue = [];
      this.settleIfDrained();
    }
  }

  private tryEndStream(): void {
    if (!this.mseFinished || !this.mediaSource || !this.sourceBuffer) return;
    if (this.sourceBuffer.updating || this.mseQueue.length > 0) return;
    if (this.mediaSource.readyState !== "open") return;
    try {
      this.mediaSource.endOfStream();
    } catch {
      /* already ended */
    }
  }

  private resetMse(): void {
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute("src");
        this.audioEl.load();
      } catch {
        /* ignore */
      }
      this.audioEl = null;
    }
    this.sourceBuffer = null;
    this.mediaSource = null;
    if (this.mediaUrl) {
      URL.revokeObjectURL(this.mediaUrl);
      this.mediaUrl = null;
    }
    this.mseFinished = false;
  }

  /* -------------------------------------------------------------- decoding */

  private scheduleBuffer(context: AudioContext, buffer: AudioBuffer): void {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain ?? context.destination);

    const startAt = Math.max(context.currentTime + 0.03, this.nextStartAt);
    source.start(startAt);
    this.nextStartAt = startAt + buffer.duration;
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      this.settleIfDrained();
    };
  }

  private concat(parts: ArrayBuffer[]): ArrayBuffer {
    const length = parts.reduce((total, part) => total + part.byteLength, 0);
    const merged = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      merged.set(new Uint8Array(part), offset);
      offset += part.byteLength;
    }
    return merged.buffer;
  }

  private async ensureContext(): Promise<AudioContext> {
    if (this.context) return this.context;

    const AudioCtor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioCtor) {
      throw new Error("This browser does not support Web Audio playback.");
    }

    const context = new AudioCtor();
    const gain = context.createGain();
    gain.gain.value = this.muted ? 0 : 1;
    gain.connect(context.destination);
    this.context = context;
    this.gain = gain;
    return context;
  }

  private pcmToBuffer(context: AudioContext, chunk: VoiceAudioChunk): AudioBuffer {
    const sampleRate = chunk.sampleRate ?? 24_000;
    const channels = chunk.channels ?? 1;
    const view = new DataView(chunk.data);
    const frameCount = Math.floor(chunk.data.byteLength / 2 / channels);
    if (frameCount <= 0) {
      throw new Error("Empty PCM audio chunk.");
    }

    const buffer = context.createBuffer(channels, frameCount, sampleRate);
    for (let channel = 0; channel < channels; channel += 1) {
      const output = buffer.getChannelData(channel);
      for (let frame = 0; frame < frameCount; frame += 1) {
        const offset = (frame * channels + channel) * 2;
        output[frame] = view.getInt16(offset, true) / 32768;
      }
    }
    return buffer;
  }
}
