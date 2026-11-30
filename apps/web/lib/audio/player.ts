/**
 * Gapless playback for streamed TTS.
 *
 * The backend streams one `audio_chunk` + binary frame per sentence. WAV chunks
 * are decoded and scheduled on a single AudioContext; raw 16-bit PCM (the
 * preferred path, one header for the whole turn) is converted directly. Every
 * chunk is scheduled at `max(now, nextStart)` so sentences join without the
 * 50–200 ms gaps that per-sentence WAV headers cause.
 *
 * Autoplay policy: `resume()` is called from the orb gesture before the call
 * starts. Muting stops and drops queued audio; it never stops the transcript.
 */

import type { VoiceAudioChunk } from "@/lib/voice/types";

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

  get isMuted(): boolean {
    return this.muted;
  }

  /** True while decoded or still-decoding audio is queued. */
  isPlaying(): boolean {
    return this.pendingDecodes > 0 || this.sources.size > 0;
  }

  /** Resolves once the last scheduled chunk has finished playing. */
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
    if (next) this.clear();
  }

  /** Must run inside a user gesture the first time (autoplay policy). */
  async resume(): Promise<void> {
    const context = await this.ensureContext();
    if (context.state === "suspended") await context.resume();
  }

  async enqueue(chunk: VoiceAudioChunk): Promise<void> {
    if (this.muted || this.closing) return;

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
    } finally {
      this.pendingDecodes -= 1;
      this.settleIfDrained();
    }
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
