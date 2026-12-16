// Turns raw Beat This peaks into a continuous, bar-numbered grid for lighting cues:
//  - fills gaps where the network found no beats (beatless breakdowns, intros), holding tempo
//  - picks one meter (3 or 4) for the song and the bar phase with a small Viterbi decoder over
//    the network's downbeat activations. A phase reset (a short or long bar) is expensive: it only
//    happens when several bars in a row agree, so one ambiguous entrance cannot cut a bar short.

import { BEAT_THIS_FPS } from './beatThisFrontend';
import { estimateBeatPeriod } from './songFeatures';

export interface GridBeat {
  time: number;
  /** 1-based position in the bar. */
  beatInBar: number;
  /** 1-based bar number. */
  bar: number;
  /** True when the beat was filled in to keep the grid continuous. */
  interpolated: boolean;
}

/** Insert evenly spaced beats wherever consecutive beats are more than 1.5 beats apart, and extend to both ends. */
export function fillBeatGaps(beats: number[], duration: number): { time: number; interpolated: boolean }[] {
  if (beats.length < 2) return beats.map((time) => ({ time, interpolated: false }));
  const period = estimateBeatPeriod(beats);
  if (!(period > 0)) return beats.map((time) => ({ time, interpolated: false }));
  const out: { time: number; interpolated: boolean }[] = [];
  // Before the first detected beat.
  const lead: number[] = [];
  for (let t = beats[0] - period; t >= -0.02; t -= period) lead.unshift(Math.max(0, t));
  for (const time of lead) out.push({ time, interpolated: true });
  for (let i = 0; i < beats.length; i++) {
    out.push({ time: beats[i], interpolated: false });
    const next = beats[i + 1];
    if (next === undefined) break;
    const gap = next - beats[i];
    if (gap > 1.5 * period) {
      const n = Math.max(1, Math.round(gap / period));
      for (let k = 1; k < n; k++) out.push({ time: beats[i] + (gap * k) / n, interpolated: true });
    }
  }
  for (let t = beats[beats.length - 1] + period; t < duration - period * 0.25; t += period) out.push({ time: t, interpolated: true });
  return out;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Downbeat probability at each beat: strongest activation within ±2 frames. */
export function downbeatEvidence(times: number[], downbeatLogits: Float32Array, fps = BEAT_THIS_FPS): number[] {
  return times.map((t) => {
    const f = Math.round(t * fps);
    let best = -Infinity;
    for (let k = f - 2; k <= f + 2; k++) if (k >= 0 && k < downbeatLogits.length) best = Math.max(best, downbeatLogits[k]);
    return best === -Infinity ? 0.5 : sigmoid(best);
  });
}

/**
 * Viterbi over "position in bar" for a fixed meter. A beat normally advances the position by
 * one; a reset to any position costs `resetPenalty` (log domain). Interpolated beats carry no
 * evidence. Returns the best positions (0 = downbeat) and the path score.
 */
export function decodeMeter(evidence: number[], informative: boolean[], meter: number, resetPenalty = 20): { positions: number[]; score: number } {
  const n = evidence.length;
  if (!n) return { positions: [], score: 0 };
  const eps = 1e-4;
  const emit = (i: number, pos: number) => {
    if (!informative[i]) return 0;
    const p = Math.min(1 - eps, Math.max(eps, evidence[i]));
    return Math.log(pos === 0 ? p : 1 - p);
  };
  let score = Array.from({ length: meter }, (_, pos) => emit(0, pos));
  const back: Int8Array[] = [];
  for (let i = 1; i < n; i++) {
    const bestPrev = score.reduce((b, v, k) => (v > score[b] ? k : b), 0);
    const next = new Array<number>(meter);
    const ptr = new Int8Array(meter);
    for (let pos = 0; pos < meter; pos++) {
      const from = (pos - 1 + meter) % meter;
      let s = score[from];
      let p = from;
      if (score[bestPrev] - resetPenalty > s) { s = score[bestPrev] - resetPenalty; p = bestPrev; }
      next[pos] = s + emit(i, pos);
      ptr[pos] = p;
    }
    back.push(ptr);
    score = next;
  }
  let pos = score.reduce((b, v, k) => (v > score[b] ? k : b), 0);
  const total = score[pos];
  const positions = new Array<number>(n);
  positions[n - 1] = pos;
  for (let i = n - 1; i > 0; i--) {
    pos = back[i - 1][pos];
    positions[i - 1] = pos;
  }
  return { positions, score: total };
}

/** Build the full grid: continuous beats, a song meter of 3 or 4, and bar numbers. */
export function buildBeatGrid(beats: number[], downbeatLogits: Float32Array, duration: number): { grid: GridBeat[]; beatsPerBar: number; downbeats: number[] } {
  const filled = fillBeatGaps(beats, duration);
  if (!filled.length) return { grid: [], beatsPerBar: 4, downbeats: [] };
  const times = filled.map((b) => b.time);
  const informative = filled.map((b) => !b.interpolated);
  const evidence = downbeatEvidence(times, downbeatLogits);
  const four = decodeMeter(evidence, informative, 4);
  const three = decodeMeter(evidence, informative, 3);
  // Prefer 4/4 unless 3/4 explains the downbeats clearly better (per informative beat).
  const informativeCount = Math.max(1, informative.filter(Boolean).length);
  const useThree = (three.score - four.score) / informativeCount > 0.05;
  const meter = useThree ? 3 : 4;
  const positions = useThree ? three.positions : four.positions;
  const grid: GridBeat[] = [];
  let bar = 0;
  for (let i = 0; i < filled.length; i++) {
    if (positions[i] === 0 || i === 0) bar++;
    grid.push({ time: times[i], beatInBar: positions[i] + 1, bar, interpolated: filled[i].interpolated });
  }
  const downbeats = grid.filter((g) => g.beatInBar === 1).map((g) => g.time);
  return { grid, beatsPerBar: meter, downbeats };
}
