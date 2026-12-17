import { MetronomeEngine, isMeasureDownbeat } from '../metronome';
import { beatsInWindow, heardContextTime, songPositionAt } from './audioClock';

export interface EngineTrack {
  id: string;
  buffer: AudioBuffer;
  gain: number;
}

export interface MetronomeSettings {
  secondsPerBeat: number;
  beatsPerBar: number;
  /**
   * Detected beats (song seconds, ascending). When present the metronome clicks on them, so it
   * follows the music's real phase and tempo changes instead of a fixed BPM counted from 0 s.
   */
  beats?: { time: number; downbeat: boolean }[];
}

/** Index of the first beat at or after `seconds`. */
export function firstBeatAtOrAfter(beats: { time: number }[], seconds: number): number {
  let lo = 0;
  let hi = beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid].time < seconds - 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

interface LiveTrack {
  id: string;
  buffer: AudioBuffer;
  gainNode: GainNode;
  source: AudioBufferSourceNode | null;
}

const GAIN_SMOOTHING_SECONDS = 0.012;
const METRONOME_LOOKAHEAD_SECONDS = 0.15;
const METRONOME_TICK_MS = 25;

/**
 * Sample-accurate transport built on Web Audio.
 *
 * Every track (the full mix, or each stem) plays from its decoded AudioBuffer through its
 * own GainNode, so mute/solo/volume change instantly without re-rendering audio. The
 * position is read from the AudioContext output clock, which the UI samples every frame.
 */
export class PlaybackEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private tracks: LiveTrack[] = [];
  private pendingTracks: EngineTrack[] = [];
  private playing = false;
  private startContextTime = 0;
  private startOffset = 0;
  private pausedPosition = 0;
  private lastPosition = 0;
  private duration = 0;
  private fallbackStartMs = 0;
  private metronome: MetronomeSettings | null = null;
  private metronomeEngine: MetronomeEngine;
  private metronomeTimer: number | null = null;
  private nextBeatIndex = 0;
  private metronomeClicks: (() => void)[] = [];
  private countInClicks: (() => void)[] = [];

  constructor(metronomeEngine: MetronomeEngine = new MetronomeEngine()) {
    this.metronomeEngine = metronomeEngine;
  }

  get previewTracks(): readonly EngineTrack[] {
    return this.pendingTracks;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Creates (on first use, inside a user gesture) and resumes the audio context. */
  ensureContext(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.metronomeEngine.setAudioContext(this.ctx);
      this.applyTracks(this.pendingTracks);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setDuration(seconds: number): void {
    this.duration = Math.max(0, seconds);
  }

  /**
   * Replaces the playing material. When only gains changed (same ids and buffers) the
   * sources keep running and the gains glide, so mixer moves never interrupt playback.
   */
  setTracks(tracks: EngineTrack[]): void {
    this.pendingTracks = tracks;
    if (!this.ctx) return;
    const sameMaterial =
      tracks.length === this.tracks.length &&
      tracks.every((track, i) => this.tracks[i].id === track.id && this.tracks[i].buffer === track.buffer);
    if (sameMaterial) {
      tracks.forEach((track, i) => this.setGainNode(this.tracks[i].gainNode, track.gain));
      return;
    }
    const position = this.position();
    this.stopSources();
    this.applyTracks(tracks);
    if (this.playing) this.startSources(this.ctx.currentTime, position);
  }

  play(fromSeconds: number, atContextTime?: number): void {
    const ctx = this.ensureContext();
    this.stopSources();
    this.playing = true;
    const offset = this.clamp(fromSeconds);
    this.lastPosition = offset;
    this.pausedPosition = offset;
    if (!ctx) {
      this.startOffset = offset;
      this.fallbackStartMs = performance.now();
      return;
    }
    const when = Math.max(ctx.currentTime, atContextTime ?? ctx.currentTime);
    this.startSources(when, offset);
    this.restartMetronome();
  }

  /** Stops playback and returns the position it stopped at. */
  pause(): number {
    const position = this.playing ? this.position() : this.pausedPosition;
    this.playing = false;
    this.stopSources();
    this.stopMetronome();
    cancelAll(this.countInClicks);
    this.pausedPosition = position;
    this.lastPosition = position;
    return position;
  }

  seek(seconds: number): void {
    const target = this.clamp(seconds);
    this.pausedPosition = target;
    this.lastPosition = target;
    if (!this.playing) return;
    if (!this.ctx) {
      this.startOffset = target;
      this.fallbackStartMs = performance.now();
      return;
    }
    this.stopSources();
    this.startSources(this.ctx.currentTime, target);
    this.restartMetronome();
  }

  /** The song position being heard right now. Monotonic while playing. */
  position(): number {
    if (!this.playing) return this.pausedPosition;
    let position: number;
    if (!this.ctx) {
      position = songPositionAt(performance.now() / 1000, this.fallbackStartMs / 1000, this.startOffset, this.duration);
    } else {
      position = songPositionAt(heardContextTime(this.ctx, performance.now()), this.startContextTime, this.startOffset, this.duration);
    }
    if (position < this.lastPosition) position = this.lastPosition;
    this.lastPosition = position;
    return position;
  }

  hasReachedEnd(): boolean {
    return this.playing && this.duration > 0 && this.position() >= this.duration - 1e-3;
  }

  setMetronome(settings: MetronomeSettings | null): void {
    this.metronome = settings;
    this.restartMetronome();
  }

  /**
   * Schedules count-in clicks on the audio clock and returns the context time the
   * music should start, so the first downbeat lands exactly one beat after the last click.
   */
  scheduleCountIn(totalBeats: number, secondsPerBeat: number, isDownbeat: (index: number) => boolean): number | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    cancelAll(this.countInClicks);
    const firstClick = ctx.currentTime + 0.03;
    for (let i = 0; i < totalBeats; i++) {
      this.countInClicks.push(this.metronomeEngine.playClick(isDownbeat(i), firstClick + i * secondsPerBeat));
    }
    return firstClick + totalBeats * secondsPerBeat;
  }

  dispose(): void {
    this.pause();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.tracks = [];
  }

  private clamp(seconds: number): number {
    const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    return this.duration > 0 ? Math.min(safe, this.duration) : safe;
  }

  private applyTracks(tracks: EngineTrack[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    for (const track of this.tracks) track.gainNode.disconnect();
    this.tracks = tracks.map((track) => {
      const gainNode = ctx.createGain();
      gainNode.gain.value = track.gain;
      gainNode.connect(this.master!);
      return { id: track.id, buffer: track.buffer, gainNode, source: null };
    });
  }

  private setGainNode(node: GainNode, value: number): void {
    if (!this.ctx) return;
    node.gain.cancelScheduledValues(this.ctx.currentTime);
    node.gain.setTargetAtTime(value, this.ctx.currentTime, GAIN_SMOOTHING_SECONDS);
  }

  private startSources(when: number, offset: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.startContextTime = when;
    this.startOffset = offset;
    for (const track of this.tracks) {
      if (offset >= track.buffer.duration) continue;
      const source = ctx.createBufferSource();
      source.buffer = track.buffer;
      source.connect(track.gainNode);
      source.start(when, offset);
      track.source = source;
    }
  }

  private stopSources(): void {
    for (const track of this.tracks) {
      if (!track.source) continue;
      try {
        track.source.stop();
      } catch {
        // already stopped
      }
      track.source.disconnect();
      track.source = null;
    }
  }

  private restartMetronome(): void {
    this.stopMetronome();
    if (!this.playing || !this.metronome || !this.ctx) return;
    const beats = this.metronome.beats;
    this.nextBeatIndex = beats?.length
      ? firstBeatAtOrAfter(beats, this.startOffset)
      : Math.ceil(this.startOffset / this.metronome.secondsPerBeat - 1e-6);
    const tick = () => this.scheduleMetronome();
    tick();
    this.metronomeTimer = window.setInterval(tick, METRONOME_TICK_MS);
  }

  private stopMetronome(): void {
    cancelAll(this.metronomeClicks);
    if (this.metronomeTimer !== null) window.clearInterval(this.metronomeTimer);
    this.metronomeTimer = null;
  }

  private scheduleMetronome(): void {
    const ctx = this.ctx;
    const settings = this.metronome;
    if (!ctx || !settings || !this.playing) return;
    const spb = settings.secondsPerBeat;
    const horizonSong = this.startOffset + (ctx.currentTime + METRONOME_LOOKAHEAD_SECONDS - this.startContextTime);
    const beats = settings.beats;
    if (beats?.length) {
      while (this.nextBeatIndex < beats.length && beats[this.nextBeatIndex].time < horizonSong) {
        const beat = beats[this.nextBeatIndex++];
        const when = this.startContextTime + (beat.time - this.startOffset);
        if (when >= ctx.currentTime - 0.005) this.metronomeClicks.push(this.metronomeEngine.playClick(beat.downbeat, when));
      }
      if (this.metronomeClicks.length > 64) this.metronomeClicks = this.metronomeClicks.slice(-16);
      return;
    }
    const fromSong = this.nextBeatIndex * spb;
    for (const index of beatsInWindow(fromSong, horizonSong, spb)) {
      const when = this.startContextTime + (index * spb - this.startOffset);
      if (when >= ctx.currentTime - 0.005 && (this.duration <= 0 || index * spb <= this.duration)) {
        this.metronomeClicks.push(this.metronomeEngine.playClick(isMeasureDownbeat(index, settings.beatsPerBar), when));
      }
      this.nextBeatIndex = index + 1;
    }
    if (this.metronomeClicks.length > 64) this.metronomeClicks = this.metronomeClicks.slice(-16);
  }

}

function cancelAll(cancels: (() => void)[]): void {
  for (const cancel of cancels.splice(0)) cancel();
}
