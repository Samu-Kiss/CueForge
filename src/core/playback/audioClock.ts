/**
 * Audio-clock helpers. The playhead follows the AudioContext clock, corrected to the
 * moment the sound actually leaves the speakers, so what you see matches what you hear.
 */
export interface ClockSource {
  currentTime: number;
  outputLatency?: number;
  baseLatency?: number;
  getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
}

/** Context time of the sample being heard right now, interpolated to `perfNowMs`. */
export function heardContextTime(ctx: ClockSource, perfNowMs: number): number {
  const stamp = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : undefined;
  if (stamp && stamp.contextTime && stamp.performanceTime) {
    const elapsed = Math.max(0, (perfNowMs - stamp.performanceTime) / 1000);
    // Never run more than one 100 ms ahead of the render clock if the audio thread stalls.
    return Math.min(stamp.contextTime + elapsed, ctx.currentTime + 0.1);
  }
  const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return ctx.currentTime - latency;
}

/** Song position for a transport started at `startContextTime` from `startOffset`. */
export function songPositionAt(
  heardTime: number,
  startContextTime: number,
  startOffset: number,
  durationSeconds: number
): number {
  const position = startOffset + Math.max(0, heardTime - startContextTime);
  return durationSeconds > 0 ? Math.min(position, durationSeconds) : position;
}

/** Metronome beats (index and song time) that fall in [fromSeconds, toSeconds). */
export function beatsInWindow(fromSeconds: number, toSeconds: number, secondsPerBeat: number): number[] {
  if (!(secondsPerBeat > 0) || toSeconds <= fromSeconds) return [];
  const beats: number[] = [];
  for (let index = Math.max(0, Math.ceil(fromSeconds / secondsPerBeat - 1e-6)); index * secondsPerBeat < toSeconds; index++) {
    if (index >= 0) beats.push(index);
  }
  return beats;
}

/** Linear gain each stem gets in the mix: mute wins, any solo silences the non-solo stems. */
export function stemGains(stems: { id: string; muted: boolean; solo: boolean; volume: number }[]): Map<string, number> {
  const anySolo = stems.some((stem) => stem.solo);
  return new Map(
    stems.map((stem) => [stem.id, stem.muted || (anySolo && !stem.solo) ? 0 : Math.max(0, stem.volume)])
  );
}

/** Where the visual sync offset (ms) is kept, per browser. */
export const VISUAL_SYNC_KEY = 'cueforge.visualSyncMs';

/**
 * How far ahead of the heard position the screen should draw. A frame computed now is shown
 * about one frame later, so the playhead and the running cue lead by one frame interval
 * (capped, so a stalled frame does not throw it off), plus the user's own offset for
 * displays and outputs that add their own delay (Bluetooth, TVs).
 */
export function displayLeadSeconds(frameIntervalMs: number, userOffsetMs = 0): number {
  const frame = Number.isFinite(frameIntervalMs) ? Math.max(0, Math.min(34, frameIntervalMs)) : 0;
  const user = Number.isFinite(userOffsetMs) ? Math.max(-500, Math.min(500, userOffsetMs)) : 0;
  return (frame + user) / 1000;
}
