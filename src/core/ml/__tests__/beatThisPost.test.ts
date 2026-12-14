import { describe, expect, it } from 'vitest';
import { aggregatePrediction, deduplicatePeaks, minimalPostprocess, splitPiece } from '../beatThisPost';

describe('Beat This chunking', () => {
  it('splits long pieces like split_piece(avoid_short_end=True)', () => {
    const frames = 4000;
    const chunks = splitPiece(new Float32Array(frames * 128).map((_, i) => Math.floor(i / 128)), frames);
    expect(chunks.map((c) => c.start)).toEqual([-6, 1482, 2506]);
    expect(chunks.every((c) => c.length === 1500)).toBe(true);
    // First chunk: 6 zero frames, then frame 0.
    expect(chunks[0].data[5 * 128]).toBe(0);
    expect(chunks[0].data[7 * 128]).toBe(1);
    // Last chunk: ends with 6 zero frames after frame 3999.
    expect(chunks[2].data[1493 * 128]).toBe(3999);
    expect(chunks[2].data[1494 * 128]).toBe(0);
  });

  it('keeps short pieces as one padded chunk', () => {
    const chunks = splitPiece(new Float32Array(100 * 128), 100);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].start).toBe(-6);
    expect(chunks[0].length).toBe(112);
  });

  it('aggregates with keep_first and drops borders', () => {
    const frames = 4000;
    const chunks = splitPiece(new Float32Array(frames * 128), frames);
    const preds = chunks.map((c, i) => ({ beat: new Float32Array(c.length).fill(i + 1), downbeat: new Float32Array(c.length).fill(-(i + 1)) }));
    const { beat, downbeat } = aggregatePrediction(preds, chunks.map((c) => c.start), frames);
    expect(beat[0]).toBe(1);
    expect(beat[1487]).toBe(1); // last frame covered by chunk 0 (start -6 + 1494 - 1)
    expect(beat[1488]).toBe(2);
    expect(beat[2511]).toBe(2); // chunk 1 still wins where it overlaps chunk 2
    expect(beat[2976]).toBe(3);
    expect(beat[3999]).toBe(3);
    expect(downbeat[3999]).toBe(-3);
    expect(Array.from(beat).every((v) => v !== -1000)).toBe(true);
  });
});

describe('Beat This minimal postprocessing', () => {
  it('averages adjacent peaks', () => {
    // Same running-mean quirk as the Python reference: 22 is 1.5 frames from the mean 20.5.
    expect(deduplicatePeaks([3, 4, 10, 20, 21, 22])).toEqual([3.5, 10, 20.5, 22]);
  });

  it('picks local maxima above 0 and snaps downbeats to beats', () => {
    const beat = new Float32Array(200).fill(-5);
    const downbeat = new Float32Array(200).fill(-5);
    for (const f of [25, 50, 75, 100, 125]) { beat[f] = 3; beat[f - 1] = 1; }
    beat[150] = -0.5; // below threshold
    downbeat[26] = 2; downbeat[124] = 1;
    const { beats, downbeats } = minimalPostprocess(beat, downbeat);
    expect(beats).toEqual([0.5, 1, 1.5, 2, 2.5]);
    expect(downbeats).toEqual([0.5, 2.5]);
  });
});
