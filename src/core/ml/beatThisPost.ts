// Chunking and "minimal" post-processing from beat_this (CPJKU, MIT):
// inference.split_piece / aggregate_prediction (keep_first) and
// model/postprocessor.Postprocessor.postp_minimal + deduplicate_peaks.

import { BEAT_THIS_FPS, BEAT_THIS_N_MELS } from './beatThisFrontend';

export const CHUNK_SIZE = 1500;
export const BORDER_SIZE = 6;

export interface SpectChunk {
  /** Start frame in the piece (may be negative for the first chunk). */
  start: number;
  /** chunkLength x 128 values, zero-padded where the chunk runs past the piece. */
  data: Float32Array;
  /** Number of frames in this chunk (CHUNK_SIZE unless the piece is shorter). */
  length: number;
}

/** split_piece(spect, 1500, border_size=6, avoid_short_end=True). */
export function splitPiece(spect: Float32Array, frames: number, chunkSize = CHUNK_SIZE, border = BORDER_SIZE): SpectChunk[] {
  const starts: number[] = [];
  for (let s = -border; s < frames - border; s += chunkSize - 2 * border) starts.push(s);
  if (frames > chunkSize - 2 * border && starts.length) starts[starts.length - 1] = frames - (chunkSize - border);
  return starts.map((start) => {
    const from = Math.max(start, 0);
    const to = Math.min(start + chunkSize, frames);
    const left = Math.max(0, -start);
    const right = Math.max(0, Math.min(border, start + chunkSize - frames));
    const length = left + (to - from) + right;
    const data = new Float32Array(length * BEAT_THIS_N_MELS);
    data.set(spect.subarray(from * BEAT_THIS_N_MELS, to * BEAT_THIS_N_MELS), left * BEAT_THIS_N_MELS);
    return { start, data, length };
  });
}

/** aggregate_prediction(..., overlap_mode='keep_first'): earlier chunks win in overlaps. */
export function aggregatePrediction(
  predictions: { beat: Float32Array; downbeat: Float32Array }[],
  starts: number[],
  frames: number,
  chunkSize = CHUNK_SIZE,
  border = BORDER_SIZE,
): { beat: Float32Array; downbeat: Float32Array } {
  const beat = new Float32Array(frames).fill(-1000);
  const downbeat = new Float32Array(frames).fill(-1000);
  for (let c = predictions.length - 1; c >= 0; c--) {
    const start = starts[c];
    const pb = predictions[c].beat, pd = predictions[c].downbeat;
    // Python slice target[start+border : start+chunk-border] = pred[border:-border];
    // the target slice clips at the piece end, like numpy/torch assignment requires equal lengths.
    const from = start + border;
    const to = Math.min(start + chunkSize - border, frames);
    for (let t = Math.max(0, from); t < to; t++) {
      const k = t - start;
      if (k < pb.length - border) { beat[t] = pb[k]; downbeat[t] = pd[k]; }
    }
  }
  return { beat, downbeat };
}

/** deduplicate_peaks(peaks, width=1): average runs of adjacent peak frames. */
export function deduplicatePeaks(peaks: number[], width = 1): number[] {
  const result: number[] = [];
  if (!peaks.length) return result;
  let p = peaks[0];
  let c = 1;
  for (let i = 1; i < peaks.length; i++) {
    const p2 = peaks[i];
    if (p2 - p <= width) {
      c += 1;
      p += (p2 - p) / c;
    } else {
      result.push(p);
      p = p2;
      c = 1;
    }
  }
  result.push(p);
  return result;
}

function peakFrames(logits: Float32Array): number[] {
  const out: number[] = [];
  for (let t = 0; t < logits.length; t++) {
    const v = logits[t];
    if (!(v > 0)) continue;
    let isMax = true;
    // max_pool1d(kernel 7, stride 1, padding 3): pad with -inf, so edges compare to real neighbours only.
    for (let k = Math.max(0, t - 3); k <= Math.min(logits.length - 1, t + 3); k++) {
      if (logits[k] > v) { isMax = false; break; }
    }
    if (isMax) out.push(t);
  }
  return out;
}

/** Postprocessor(type='minimal'): beat and downbeat times in seconds. */
export function minimalPostprocess(beatLogits: Float32Array, downbeatLogits: Float32Array, fps = BEAT_THIS_FPS) {
  const beats = deduplicatePeaks(peakFrames(beatLogits)).map((f) => f / fps);
  let downbeats = deduplicatePeaks(peakFrames(downbeatLogits)).map((f) => f / fps);
  if (beats.length) {
    downbeats = downbeats.map((d) => {
      let best = 0;
      for (let i = 1; i < beats.length; i++) if (Math.abs(beats[i] - d) < Math.abs(beats[best] - d)) best = i;
      return beats[best];
    });
  }
  downbeats = Array.from(new Set(downbeats)).sort((a, b) => a - b);
  return { beats, downbeats };
}
