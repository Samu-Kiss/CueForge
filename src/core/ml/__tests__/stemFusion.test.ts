import { describe, expect, it } from 'vitest';
import { mixStems, stemBarLevels, stemPresence, fuseStems } from '../stemFusion';
import { BarFeatures } from '../songFeatures';
import { detectEvents } from '../songStructure';

const sr = 8000;
const bars = Array.from({ length: 8 }, (_, i) => ({ start: i, end: i + 1 }));
function tone(freq: number, activeBars: number[], gain = 0.5) {
  const x = new Float32Array(sr * 8);
  for (const b of activeBars) for (let i = b * sr; i < (b + 1) * sr; i++) x[i] = gain * Math.sin(2 * Math.PI * freq * i / sr);
  return x;
}

describe('stem presence', () => {
  it('scales each stem to its own level and keeps silence at zero', () => {
    const levels = stemBarLevels({ type: 'bass', sampleRate: sr, channels: [tone(60, [4, 5, 6, 7], 0.05)] }, bars);
    expect(levels.slice(0, 4)).toEqual([0, 0, 0, 0]);
    levels.slice(4).forEach((v) => expect(v).toBeCloseTo(1, 1));
  });

  it('separates the kick (low drums) from snares and hats', () => {
    const drums = new Float32Array(sr * 8);
    const snare = tone(2500, [0, 1, 2, 3]);
    const kick = tone(55, [4, 5, 6, 7]);
    for (let i = 0; i < drums.length; i++) drums[i] = snare[i] + kick[i];
    const p = stemPresence([{ type: 'drums', sampleRate: sr, channels: [drums] }], bars);
    expect(p[1].drums).toBeGreaterThan(0.5);
    expect(p[1].kick).toBeLessThan(0.2);
    expect(p[5].kick).toBeGreaterThan(0.8);
  });

  it('lets stems reveal a drop and a breakdown the mix features miss', () => {
    // Flat mix features: nothing to see without stems.
    const flat: BarFeatures[] = Array.from({ length: 24 }, (_, i) => ({ start: i * 2, end: i * 2 + 2, beats: 4, low: 0.5, mid: 0.5, high: 0.5, loudness: 0.6, flux: 0.5 }));
    expect(detectEvents(flat)).toEqual([]);
    const on = (from: number, to: number) => (i: number) => (i >= from && i < to ? 1 : 0);
    const kickOn = (i: number) => on(8, 16)(i) || on(20, 24)(i);
    const presence = flat.map((_, i) => ({ drums: kickOn(i) || (i >= 4 && i < 8 ? 0.6 : 0), kick: kickOn(i), bass: kickOn(i), other: 0.6 }));
    const kinds = detectEvents(fuseStems(flat, presence)).map((e) => [e.kind, e.start / 2]);
    expect(kinds).toContainEqual(['drop', 8]);
    expect(kinds).toContainEqual(['breakdown', 16]);
  });
});

describe('mixStems', () => {
  it('sums stems into one mono channel without clipping', () => {
    const a = { type: 'drums' as const, sampleRate: sr, channels: [new Float32Array([0.8, 0.2])] };
    const b = { type: 'bass' as const, sampleRate: sr, channels: [new Float32Array([0.8, 0.1])] };
    const mix = mixStems([a, b])!;
    expect(mix.channels[0][0]).toBeCloseTo(1, 5);
    expect(mix.channels[0][1]).toBeCloseTo(0.1875, 5);
  });
});
