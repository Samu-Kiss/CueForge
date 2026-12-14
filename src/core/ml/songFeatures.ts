// Bar-level descriptors computed from the Beat This log-mel spectrogram (50 fps, 128 slaney
// mel bands from 30 Hz to 11 kHz). They feed the drop/build/breakdown rules, which no
// pretrained model labels directly.

import { BEAT_THIS_FPS, BEAT_THIS_N_MELS, beatThisMelFilterbank } from './beatThisFrontend';

export interface Bar {
  start: number;
  end: number;
  /** Beats in the bar (from the tracked beats), at least 1. */
  beats: number;
}

/** Per-bar presence (0..1) of each stem role, when stems are loaded. */
export interface StemPresence { drums?: number; kick?: number; bass?: number; vocals?: number; other?: number }

export interface BarFeatures extends Bar {
  /** Stem presence in this bar, only when stems are loaded. */
  stems?: StemPresence;
  /** Sub-bass and kick region, about 30–150 Hz. */
  low: number;
  /** Body of the mix, about 200–2500 Hz: vocals, chords, leads. */
  mid: number;
  /** Air and noise, above about 4 kHz: hats, risers, white-noise sweeps. */
  high: number;
  loudness: number;
  /** Mean positive spectral flux: how percussive / busy the bar is. */
  flux: number;
}

/** Group tracked beats into bars, using the network's downbeats where they exist. */
export function barsFromBeats(beats: number[], downbeats: number[], duration: number, fallbackBeatsPerBar = 4): Bar[] {
  if (beats.length < 2) return [];
  const anchors = downbeats.length >= 2 ? downbeats : beats.filter((_, i) => i % fallbackBeatsPerBar === 0);
  const bars: Bar[] = [];
  const medianBeat = median(beats.slice(1).map((b, i) => b - beats[i]));
  for (let i = 0; i < anchors.length; i++) {
    const start = anchors[i];
    const next = anchors[i + 1];
    const end = next ?? Math.min(duration, start + medianBeat * fallbackBeatsPerBar);
    if (end <= start) continue;
    const count = beats.filter((b) => b >= start - 1e-6 && b < end - 1e-6).length;
    bars.push({ start, end, beats: Math.max(1, count) });
  }
  return bars;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Beat period from tracked beats. Peaks are quantised to 20 ms frames, so a plain median of the
 * intervals is biased (0.46875 s reads as 0.46 or 0.48). Average over runs of steady beats instead.
 */
export function estimateBeatPeriod(beats: number[]): number {
  if (beats.length < 2) return 0;
  const intervals = beats.slice(1).map((b, i) => b - beats[i]);
  const m = median(intervals);
  let span = 0, count = 0, runStart = 0, runLength = 0;
  const flush = (end: number) => {
    if (runLength >= 2) { span += beats[end] - beats[runStart]; count += runLength; }
  };
  for (let i = 0; i < intervals.length; i++) {
    if (Math.abs(intervals[i] - m) <= 0.15 * m) {
      if (runLength === 0) runStart = i;
      runLength++;
    } else {
      flush(i);
      runLength = 0;
    }
  }
  flush(intervals.length);
  return count ? span / count : m;
}

function bandRanges() {
  // Centre frequency of each mel band = the peak of its triangular filter.
  const fb = beatThisMelFilterbank();
  const nBins = fb.length / BEAT_THIS_N_MELS;
  const centre: number[] = [];
  for (let m = 0; m < BEAT_THIS_N_MELS; m++) {
    let best = 0;
    for (let b = 1; b < nBins; b++) if (fb[m * nBins + b] > fb[m * nBins + best]) best = b;
    centre.push((best * 11025) / (nBins - 1));
  }
  const pick = (lo: number, hi: number) => centre.map((f, m) => (f >= lo && f <= hi ? m : -1)).filter((m) => m >= 0);
  return { low: pick(0, 150), mid: pick(200, 2500), high: pick(4000, 11025) };
}

/** Raw (un-normalised) per-bar features. */
export function computeBarFeatures(spect: Float32Array, frames: number, bars: Bar[]): BarFeatures[] {
  const bands = bandRanges();
  const n = BEAT_THIS_N_MELS;
  const frameMean = (t: number, idx: number[]) => {
    let s = 0;
    for (const m of idx) s += spect[t * n + m];
    return s / Math.max(1, idx.length);
  };
  const flux = new Float32Array(frames);
  for (let t = 1; t < frames; t++) {
    let s = 0;
    for (let m = 0; m < n; m++) {
      const d = spect[t * n + m] - spect[(t - 1) * n + m];
      if (d > 0) s += d;
    }
    flux[t] = s / n;
  }
  return bars.map((bar) => {
    const from = Math.max(0, Math.floor(bar.start * BEAT_THIS_FPS));
    const to = Math.min(frames, Math.max(from + 1, Math.floor(bar.end * BEAT_THIS_FPS)));
    let low = 0, mid = 0, high = 0, loud = 0, fl = 0;
    const all = Array.from({ length: n }, (_, m) => m);
    for (let t = from; t < to; t++) {
      low += frameMean(t, bands.low);
      mid += frameMean(t, bands.mid);
      high += frameMean(t, bands.high);
      loud += frameMean(t, all);
      fl += flux[t];
    }
    const count = Math.max(1, to - from);
    return { ...bar, low: low / count, mid: mid / count, high: high / count, loudness: loud / count, flux: fl / count };
  });
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

/** Scale every feature to 0..1 between the song's own 10th and 90th percentiles (clipped). */
export function normaliseBarFeatures(bars: BarFeatures[]): BarFeatures[] {
  const keys = ['low', 'mid', 'high', 'loudness', 'flux'] as const;
  const ranges = Object.fromEntries(keys.map((k) => {
    const values = bars.map((b) => b[k]);
    return [k, [percentile(values, 0.1), percentile(values, 0.9)]];
  })) as Record<(typeof keys)[number], number[]>;
  return bars.map((bar) => {
    const out = { ...bar };
    for (const k of keys) {
      const [lo, hi] = ranges[k];
      out[k] = hi - lo > 1e-9 ? Math.max(0, Math.min(1, (bar[k] - lo) / (hi - lo))) : 0.5;
    }
    return out;
  });
}
