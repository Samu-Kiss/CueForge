import { BEAT_THIS_N_MELS } from './beatThisFrontend';
import { aggregatePrediction, CHUNK_SIZE, minimalPostprocess, splitPiece } from './beatThisPost';

/**
 * Runs the Beat This network on one chunk of [frames x 128] log-mel values. The chunk is always
 * zero-padded to 1500 frames because the hosted export has a static time axis; only the first
 * `frames` outputs are used.
 */
export type BeatChunkRunner = (chunk: Float32Array, frames: number) => Promise<{ beat: Float32Array; downbeat: Float32Array }>;

export interface BeatTrackingResult {
  beats: number[];
  downbeats: number[];
  /** Frame-wise logits at 50 fps, kept for confidence estimates. */
  beatLogits: Float32Array;
  downbeatLogits: Float32Array;
}

/** Split, run, stitch and peak-pick exactly like beat_this.inference.Audio2Beats (minimal postprocessing). */
export async function trackBeats(
  spect: Float32Array,
  frames: number,
  run: BeatChunkRunner,
  onChunk?: (done: number, total: number) => void,
): Promise<BeatTrackingResult> {
  if (frames === 0) return { beats: [], downbeats: [], beatLogits: new Float32Array(0), downbeatLogits: new Float32Array(0) };
  const chunks = splitPiece(spect, frames);
  const predictions: { beat: Float32Array; downbeat: Float32Array }[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (chunk.data.length !== chunk.length * BEAT_THIS_N_MELS) throw new Error('Invalid spectrogram chunk');
    let input = chunk.data;
    if (chunk.length < CHUNK_SIZE) {
      input = new Float32Array(CHUNK_SIZE * BEAT_THIS_N_MELS);
      input.set(chunk.data);
    }
    const out = await run(input, CHUNK_SIZE);
    predictions.push({ beat: out.beat.subarray(0, chunk.length), downbeat: out.downbeat.subarray(0, chunk.length) });
    onChunk?.(i + 1, chunks.length);
  }
  const { beat, downbeat } = aggregatePrediction(predictions, chunks.map((c) => c.start), frames);
  const { beats, downbeats } = minimalPostprocess(beat, downbeat);
  return { beats, downbeats, beatLogits: beat, downbeatLogits: downbeat };
}
