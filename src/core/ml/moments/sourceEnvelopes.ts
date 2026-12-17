// Loudness, onsets and pitch classes over time for each part of the band (drums, bass, melody),
// the raw material for the musical moments. Works on separated stems when there are any, or on
// frequency bands of the mix as a rough stand-in.

import { fftRadix2InPlace } from '../../../vendor/linkseg-web/fft-radix2';

// 22050 Hz keeps everything up to 11 kHz (cymbals ring up there); a 46 ms window as before, and
// a frame every 11.6 ms so onsets are placed finely.
export const ENVELOPE_SR = 22050;
const N_FFT = 1024;
const HOP = 256; // ~86 frames per second
export const ENVELOPE_FPS = ENVELOPE_SR / HOP;
/** Frame f describes the sound around f / fps + this (the middle of its window). */
export const ENVELOPE_LATENCY = N_FFT / 2 / ENVELOPE_SR;

/** kick, snare and cymbals are bands of the drum stem; vocals is the vocal stem on its own. */
export type SourceName = 'drums' | 'bass' | 'melody' | 'vocals' | 'kick' | 'snare' | 'cymbals' | 'mix';

export interface SourceEnvelope {
  /** RMS-like band energy per frame. */
  rms: Float32Array;
  /** Rectified spectral flux of the log magnitude per frame: how much new sound starts there. */
  flux: Float32Array;
  /** 12 pitch classes per frame (row-major), melody only. */
  chroma?: Float32Array;
}

export interface SourceEnvelopes {
  fps: number;
  frames: number;
  /** True when the parts come from real stems rather than mix bands. */
  separated: boolean;
  sources: Partial<Record<SourceName, SourceEnvelope>>;
  /** Drum hits by class from a drum transcription model (ADTOF on the local server), when there is one. */
  drumHits?: DrumHits;
}

/** Onset times (s) of each drum class, as ADTOF names them. */
export type DrumHits = Partial<Record<'kick' | 'snare' | 'tom' | 'hihat' | 'cymbal', number[]>>;

/**
 * Resample to the envelope rate from any rate. Each output sample averages the input samples it
 * covers (a box filter against aliasing), so 48 kHz audio keeps its timing exactly: the old
 * whole-number decimation treated 48 kHz as 44.1 kHz and stretched every time by 8.8 %.
 */
export function toEnvelopeRate(samples: Float32Array, sampleRate: number): Float32Array {
  if (Math.abs(sampleRate - ENVELOPE_SR) < 1e-6) return samples;
  const ratio = sampleRate / ENVELOPE_SR;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  if (ratio < 1) {
    // Upsampling (a low-rate file): linear interpolation.
    for (let i = 0; i < out.length; i++) {
      const x = i * ratio;
      const a = Math.floor(x);
      const b = Math.min(samples.length - 1, a + 1);
      out[i] = samples[a] + (samples[b] - samples[a]) * (x - a);
    }
    return out;
  }
  for (let i = 0; i < out.length; i++) {
    const lo = Math.floor(i * ratio);
    const hi = Math.min(samples.length, Math.max(lo + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let k = lo; k < hi; k++) sum += samples[k];
    out[i] = sum / (hi - lo);
  }
  return out;
}

const binOf = (hz: number) => Math.max(1, Math.min(N_FFT / 2, Math.round((hz * N_FFT) / ENVELOPE_SR)));

interface Band { lo: number; hi: number }

/**
 * One STFT pass, several band envelopes. Each requested band gets its energy and flux; `chromaBand`
 * adds pitch classes from that range.
 */
export function bandEnvelopes(wave: Float32Array, bands: Record<string, Band[]>, chromaBand?: Band): { frames: number; out: Record<string, SourceEnvelope> } {
  const frames = Math.max(0, Math.floor((wave.length - N_FFT) / HOP) + 1);
  const half = N_FFT / 2;
  const hann = new Float32Array(N_FFT);
  for (let n = 0; n < N_FFT; n++) hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / N_FFT));
  const names = Object.keys(bands);
  const ranges = names.map((name) => bands[name].map((b) => [binOf(b.lo), binOf(b.hi)] as const));
  const out: Record<string, SourceEnvelope> = {};
  for (const name of names) out[name] = { rms: new Float32Array(frames), flux: new Float32Array(frames) };
  // Flux per sub-band, so a kick (a few low bins) counts as much as a hi-hat (hundreds of bins).
  const subFlux = names.map((_, i) => ranges[i].map(() => new Float32Array(frames)));
  const chroma = chromaBand ? new Float32Array(frames * 12) : undefined;
  const pitchClass = new Int8Array(half + 1).fill(-1);
  if (chromaBand) {
    for (let b = binOf(chromaBand.lo); b <= binOf(chromaBand.hi); b++) {
      const hz = (b * ENVELOPE_SR) / N_FFT;
      pitchClass[b] = ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12 + 9) % 12; // 0 = C
    }
  }
  const buf = new Float32Array(2 * N_FFT);
  let prev = new Float32Array(half + 1);
  let cur = new Float32Array(half + 1);
  for (let t = 0; t < frames; t++) {
    const start = t * HOP;
    for (let n = 0; n < N_FFT; n++) { buf[n << 1] = wave[start + n] * hann[n]; buf[(n << 1) + 1] = 0; }
    fftRadix2InPlace(buf, N_FFT);
    for (let b = 0; b <= half; b++) {
      const re = buf[b << 1], im = buf[(b << 1) + 1];
      cur[b] = re * re + im * im;
    }
    names.forEach((name, i) => {
      let energy = 0;
      ranges[i].forEach(([lo, hi], r) => {
        let flux = 0;
        for (let b = lo; b <= hi; b++) {
          energy += cur[b];
          const rise = Math.log1p(100 * cur[b]) - Math.log1p(100 * prev[b]);
          if (rise > 0 && t > 0) flux += rise;
        }
        subFlux[i][r][t] = flux;
      });
      out[name].rms[t] = Math.sqrt(energy / N_FFT);
    });
    if (chroma) for (let b = 0; b <= half; b++) if (pitchClass[b] >= 0) chroma[t * 12 + pitchClass[b]] += Math.sqrt(cur[b]);
    [prev, cur] = [cur, prev];
  }
  names.forEach((name, i) => {
    const scaled = subFlux[i].map((flux) => {
      const sorted = Array.from(flux).filter((v) => v > 0).sort((a, b) => a - b);
      const ref = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 1;
      return { flux, ref: ref || 1 };
    });
    for (let t = 0; t < frames; t++) {
      let best = 0;
      for (const { flux, ref } of scaled) best = Math.max(best, flux[t] / ref);
      out[name].flux[t] = best;
    }
  });
  if (chroma && chromaBand) {
    const name = names.find((n) => n === 'melody') ?? names[0];
    out[name].chroma = chroma;
  }
  return { frames, out };
}

const FULL: Band = { lo: 30, hi: 11000 };

/** From real stems (any subset), already at the envelope rate (toEnvelopeRate). */
export function envelopesFromStems(stems: Partial<Record<'drums' | 'bass' | 'other' | 'vocals', Float32Array>>): SourceEnvelopes {
  const sources: SourceEnvelopes['sources'] = {};
  let frames = 0;
  if (stems.drums) {
    // The whole kit, and its pieces by band: kick (lows), snare and toms (mids), cymbals and hats (highs).
    const r = bandEnvelopes(stems.drums, {
      drums: [{ lo: 30, hi: 200 }, { lo: 200, hi: 2500 }, { lo: 2500, hi: 11000 }],
      kick: [{ lo: 30, hi: 120 }],
      snare: [{ lo: 180, hi: 2400 }],
      cymbals: [{ lo: 5000, hi: 11000 }],
    });
    Object.assign(sources, { drums: r.out.drums, kick: r.out.kick, snare: r.out.snare, cymbals: r.out.cymbals });
    frames = Math.max(frames, r.frames);
  }
  // The voice on its own too, so "Vocals in" shows even while the band plays.
  if (stems.vocals) { const r = bandEnvelopes(stems.vocals, { vocals: [{ lo: 150, hi: 5000 }] }); sources.vocals = r.out.vocals; frames = Math.max(frames, r.frames); }
  if (stems.bass) { const r = bandEnvelopes(stems.bass, { bass: [{ lo: 30, hi: 400 }] }); sources.bass = r.out.bass; frames = Math.max(frames, r.frames); }
  // Vocal attacks have their own lane and must not trigger instrumental entries.
  const melodic = stems.other;
  if (melodic) {
    const r = bandEnvelopes(melodic, { melody: [{ lo: 150, hi: 5000 }] }, { lo: 130, hi: 2000 });
    sources.melody = r.out.melody;
    frames = Math.max(frames, r.frames);
  }
  const all = [stems.drums, stems.bass, stems.other, stems.vocals].filter((x): x is Float32Array => Boolean(x));
  if (all.length) { const r = bandEnvelopes(all.reduce(sum), { mix: [FULL] }); sources.mix = r.out.mix; frames = Math.max(frames, r.frames); }
  return { fps: ENVELOPE_FPS, frames, separated: true, sources };
}

/** Rough parts from one mix: highs and the kick region for drums, lows for bass, mids for melody. */
export function envelopesFromMix(mix: Float32Array): SourceEnvelopes {
  const { frames, out } = bandEnvelopes(mix, {
    drums: [{ lo: 30, hi: 90 }, { lo: 3000, hi: 11000 }],
    bass: [{ lo: 40, hi: 250 }],
    melody: [{ lo: 250, hi: 3000 }],
    mix: [FULL],
  }, { lo: 250, hi: 2000 });
  return { fps: ENVELOPE_FPS, frames, separated: false, sources: out };
}

function sum(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(Math.max(a.length, b.length));
  for (let i = 0; i < a.length; i++) out[i] += a[i];
  for (let i = 0; i < b.length; i++) out[i] += b[i];
  return out;
}
