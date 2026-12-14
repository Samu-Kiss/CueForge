import { AudioStem, extractWaveformPeaks } from '../stemManager';
import { WaveformDetail } from '../waveformDetail';

/**
 * Builds the stems' composite mix (master waveform, analysis input and the saved project
 * audio) in small time slices, yielding to the browser between them. Doing it in one go
 * froze playback for ~0.6 s with 8 five-minute stems.
 *
 * Output matches mixStemsAudio + createWaveformDetail + audioSamplesToWavBlob exactly.
 */
export interface Composite {
  mixed: Float32Array;
  sampleRate: number;
  peaks: number[];
  detail: WaveformDetail;
  wav: Blob;
}

export class CompositeCancelled extends Error {}

const SLICE_BUDGET_MS = 6;
const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function sliced(
  total: number,
  chunk: number,
  work: (start: number, end: number) => void,
  isCancelled: () => boolean
): Promise<void> {
  let i = 0;
  while (i < total) {
    const sliceStart = performance.now();
    do {
      const end = Math.min(total, i + chunk);
      work(i, end);
      i = end;
    } while (i < total && performance.now() - sliceStart < SLICE_BUDGET_MS);
    if (i < total) {
      await yieldToBrowser();
      if (isCancelled()) throw new CompositeCancelled();
    }
  }
}

export async function buildCompositeSliced(
  stems: AudioStem[],
  isCancelled: () => boolean = () => false
): Promise<Composite | null> {
  if (stems.length === 0) return null;
  const sampleRate = stems[0]?.audioBuffer?.sampleRate || 44100;
  const length = Math.max(...stems.map((s) => s.audioBuffer?.length || 0));
  if (length === 0) return null;

  // 1. Mix (same rules as mixStemsAudio: mute wins, solo isolates, hard clip at ±1).
  const mixed = new Float32Array(length);
  const hasSolo = stems.some((s) => s.solo);
  const audible = stems
    .filter((s) => !s.muted && (!hasSolo || s.solo) && s.audioBuffer)
    .map((s) => ({ data: s.audioBuffer!.getChannelData(0), volume: s.volume }));
  await sliced(length, 1 << 16, (start, end) => {
    for (const { data, volume } of audible) {
      const stop = Math.min(end, data.length);
      for (let i = start; i < stop; i++) mixed[i] += data[i] * volume;
    }
    for (let i = start; i < end; i++) {
      const s = mixed[i];
      if (s > 1) mixed[i] = 1;
      else if (s < -1) mixed[i] = -1;
    }
  }, isCancelled);

  const peaks = extractWaveformPeaks(mixed);

  // 2. Waveform min/max pyramid (same layout as createWaveformDetail for one channel).
  const blocks = Math.ceil(length / 64);
  const min = new Float32Array(blocks);
  const max = new Float32Array(blocks);
  await sliced(blocks, 4096, (start, end) => {
    for (let b = start; b < end; b++) {
      let lo = Infinity;
      let hi = -Infinity;
      const stop = Math.min(length, (b + 1) * 64);
      for (let i = b * 64; i < stop; i++) {
        const v = mixed[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      min[b] = lo;
      max[b] = hi;
    }
  }, isCancelled);
  const levels = [{ min, max }];
  while (levels[levels.length - 1].min.length > 1) {
    const prev = levels[levels.length - 1];
    const n = Math.ceil(prev.min.length / 2);
    const next = { min: new Float32Array(n), max: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      next.min[i] = Math.min(prev.min[i * 2], prev.min[i * 2 + 1] ?? Infinity);
      next.max[i] = Math.max(prev.max[i * 2], prev.max[i * 2 + 1] ?? -Infinity);
    }
    levels.push(next);
  }
  const detail: WaveformDetail = { channels: [mixed], sampleRate, length, levels };

  // 3. 16-bit mono WAV.
  const pcm = new Int16Array(length);
  await sliced(length, 1 << 16, (start, end) => {
    for (let i = start; i < end; i++) {
      const s = Math.max(-1, Math.min(1, mixed[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
  }, isCancelled);
  const header = new DataView(new ArrayBuffer(44));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  header.setUint32(4, 36 + length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, 'data');
  header.setUint32(40, length * 2, true);
  const wav = new Blob([header.buffer, pcm.buffer], { type: 'audio/wav' });

  return { mixed, sampleRate, peaks, detail, wav };
}
