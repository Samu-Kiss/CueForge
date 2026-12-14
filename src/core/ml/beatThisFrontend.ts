// Beat This! log-mel front-end, ported from beat_this/preprocessing.py (CPJKU, MIT):
// torchaudio MelSpectrogram(sample_rate=22050, n_fft=1024, hop_length=441, f_min=30,
// f_max=11000, n_mels=128, mel_scale='slaney', norm=None, normalized='frame_length', power=1)
// followed by log1p(1000 * x). center=True with reflect padding, periodic Hann window.
// 'frame_length' normalisation = torch.stft(normalized=True) = divide by sqrt(n_fft).
// Output frames run at 50 fps; layout is [frame * 128 + mel].

import { fftRadix2InPlace } from '../../vendor/linkseg-web/fft-radix2';

export const BEAT_THIS_SR = 22050;
export const BEAT_THIS_N_FFT = 1024;
export const BEAT_THIS_HOP = 441;
export const BEAT_THIS_N_MELS = 128;
export const BEAT_THIS_FPS = 50;
const F_MIN = 30;
const F_MAX = 11000;
const N_BINS = BEAT_THIS_N_FFT / 2 + 1;

// Slaney mel scale, as torchaudio.functional._hz_to_mel / _mel_to_hz.
const F_SP = 200 / 3;
const MIN_LOG_HZ = 1000;
const MIN_LOG_MEL = MIN_LOG_HZ / F_SP;
const LOGSTEP = Math.log(6.4) / 27;
const hzToMel = (f: number) => (f >= MIN_LOG_HZ ? MIN_LOG_MEL + Math.log(f / MIN_LOG_HZ) / LOGSTEP : f / F_SP);
const melToHz = (m: number) => (m >= MIN_LOG_MEL ? MIN_LOG_HZ * Math.exp(LOGSTEP * (m - MIN_LOG_MEL)) : F_SP * m);

let filterbankCache: Float64Array | null = null;

/** torchaudio.functional.melscale_fbanks(513, 30, 11000, 128, 22050, norm=None, 'slaney'), laid out [mel * 513 + bin]. */
export function beatThisMelFilterbank(): Float64Array {
  if (filterbankCache) return filterbankCache;
  const nyquist = Math.floor(BEAT_THIS_SR / 2);
  const freqs = Array.from({ length: N_BINS }, (_, i) => (nyquist * i) / (N_BINS - 1));
  const mMin = hzToMel(F_MIN);
  const mMax = hzToMel(F_MAX);
  const fPts = Array.from({ length: BEAT_THIS_N_MELS + 2 }, (_, i) =>
    melToHz(mMin + ((mMax - mMin) * i) / (BEAT_THIS_N_MELS + 1)));
  const fb = new Float64Array(BEAT_THIS_N_MELS * N_BINS);
  for (let m = 0; m < BEAT_THIS_N_MELS; m++) {
    const lower = fPts[m], center = fPts[m + 1], upper = fPts[m + 2];
    for (let b = 0; b < N_BINS; b++) {
      const down = (freqs[b] - lower) / (center - lower);
      const up = (upper - freqs[b]) / (upper - center);
      fb[m * N_BINS + b] = Math.max(0, Math.min(down, up));
    }
  }
  filterbankCache = fb;
  return fb;
}

/** Average all channels (beat_this uses signal.mean(1), not ffmpeg's -ac 1). */
export function downmixMean(channels: Float32Array[]): Float32Array {
  const length = channels[0]?.length ?? 0;
  const out = new Float32Array(length);
  if (!channels.length) return out;
  for (const channel of channels) for (let i = 0; i < length; i++) out[i] += channel[i];
  for (let i = 0; i < length; i++) out[i] /= channels.length;
  return out;
}

/** Log-mel spectrogram of mono 22050 Hz audio. Returns frames x 128, row-major. */
export function beatThisSpectrogram(wave: Float32Array): { data: Float32Array; frames: number } {
  const pad = BEAT_THIS_N_FFT / 2;
  const length = wave.length;
  if (length <= pad) return { data: new Float32Array(0), frames: 0 };
  const frames = 1 + Math.floor(length / BEAT_THIS_HOP);
  const at = (i: number) => {
    // torch 'reflect' padding: mirror without repeating the edge sample.
    if (i < 0) return wave[-i];
    if (i >= length) return wave[2 * (length - 1) - i];
    return wave[i];
  };
  const hann = new Float64Array(BEAT_THIS_N_FFT);
  for (let n = 0; n < BEAT_THIS_N_FFT; n++) hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / BEAT_THIS_N_FFT));
  const fb = beatThisMelFilterbank();
  const norm = 1 / Math.sqrt(BEAT_THIS_N_FFT);
  const buf = new Float32Array(2 * BEAT_THIS_N_FFT);
  const magnitude = new Float64Array(N_BINS);
  const data = new Float32Array(frames * BEAT_THIS_N_MELS);
  for (let t = 0; t < frames; t++) {
    const start = t * BEAT_THIS_HOP - pad;
    for (let n = 0; n < BEAT_THIS_N_FFT; n++) {
      buf[n << 1] = at(start + n) * hann[n];
      buf[(n << 1) + 1] = 0;
    }
    fftRadix2InPlace(buf, BEAT_THIS_N_FFT);
    for (let b = 0; b < N_BINS; b++) {
      const re = buf[b << 1], im = buf[(b << 1) + 1];
      magnitude[b] = Math.sqrt(re * re + im * im) * norm;
    }
    for (let m = 0; m < BEAT_THIS_N_MELS; m++) {
      let acc = 0;
      const row = m * N_BINS;
      for (let b = 0; b < N_BINS; b++) {
        const w = fb[row + b];
        if (w) acc += w * magnitude[b];
      }
      data[t * BEAT_THIS_N_MELS + m] = Math.log1p(1000 * acc);
    }
  }
  return { data, frames };
}
