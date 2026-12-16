import { describe, expect, it } from 'vitest';
import { buildBeatGrid, decodeMeter, fillBeatGaps } from '../beatGrid';
import { estimateBeatPeriod } from '../songFeatures';

const period = 60 / 128;
const quantised = (n: number, offset = 0) => Array.from({ length: n }, (_, i) => Math.round((offset + i * period) * 50) / 50);

describe('beat period', () => {
  it('is not biased by 20 ms frame quantisation', () => {
    expect(60 / estimateBeatPeriod(quantised(200))).toBeCloseTo(128, 0);
  });
});

describe('fillBeatGaps', () => {
  it('fills a beatless passage and both ends at the song tempo', () => {
    const beats = [...quantised(16, 2), ...quantised(16, 2 + 24 * period)];
    const filled = fillBeatGaps(beats, 2 + 44 * period);
    const times = filled.map((b) => b.time);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeCloseTo(period, 1);
    expect(filled.filter((b) => b.interpolated).length).toBeGreaterThan(8);
    expect(times[0]).toBeLessThan(period);
  });
});

describe('meter decoding', () => {
  it('follows downbeat evidence and keeps counting through beats without evidence', () => {
    const n = 32;
    const evidence = Array.from({ length: n }, (_, i) => (i % 4 === 1 ? 0.9 : 0.1));
    const informative = evidence.map((_, i) => i < 12 || i >= 20);
    const { positions } = decodeMeter(evidence, informative, 4);
    positions.forEach((p, i) => expect(p).toBe((i + 3) % 4));
  });

  it('keeps every bar at four beats when the downbeat evidence wobbles for a bar or two', () => {
    const n = 64;
    // Downbeats on 0, 4, 8...; around beat 18 the network briefly hears the downbeat two beats late.
    const evidence = Array.from({ length: n }, (_, i) => {
      if (i >= 16 && i < 24) return i % 4 === 2 ? 0.95 : 0.05;
      return i % 4 === 0 ? 0.85 : 0.15;
    });
    const { positions } = decodeMeter(evidence, evidence.map(() => true), 4);
    positions.forEach((p, i) => expect(p).toBe(i % 4));
  });

  it('still follows a real phase change that lasts many bars', () => {
    const n = 96;
    const evidence = Array.from({ length: n }, (_, i) => (i < 32 ? i % 4 === 0 : i % 4 === 2) ? 0.9 : 0.1);
    const { positions } = decodeMeter(evidence, evidence.map(() => true), 4);
    expect(positions[n - 2]).toBe(0);
  });

  it('numbers bars from the decoded downbeats', () => {
    const beats = quantised(64, 0.5);
    const logits = new Float32Array(Math.ceil(40 * 50)).fill(-6);
    beats.forEach((t, i) => { if (i % 4 === 2) logits[Math.round(t * 50)] = 4; });
    const { grid, beatsPerBar, downbeats } = buildBeatGrid(beats, logits, 32);
    expect(beatsPerBar).toBe(4);
    expect(downbeats[0]).toBeCloseTo(beats[2], 5); // the beats before it are a pickup bar
    const third = grid.find((g) => Math.abs(g.time - beats[2]) < 1e-6)!;
    expect(third.beatInBar).toBe(1);
    expect(third.bar).toBe(2);
  });

  it('recognises 3/4', () => {
    const beats = quantised(60, 0);
    const logits = new Float32Array(40 * 50).fill(-6);
    beats.forEach((t, i) => { if (i % 3 === 0) logits[Math.round(t * 50)] = 4; });
    expect(buildBeatGrid(beats, logits, 30).beatsPerBar).toBe(3);
  });
});
