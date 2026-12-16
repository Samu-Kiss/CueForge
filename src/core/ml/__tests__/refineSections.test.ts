import { describe, expect, it } from 'vitest';
import type { BarFeatures } from '../songFeatures';
import { refineSections } from '../songStructure';

const bar = (i: number, level: number): BarFeatures => ({ start: i * 2, end: i * 2 + 2, beats: 4, low: level, mid: level, high: level, loudness: level, flux: level });

describe('refineSections', () => {
  // 32 bars of 2 s: quiet 0-7, loud 8-23, quiet 24-31.
  const bars = Array.from({ length: 32 }, (_, i) => bar(i, i >= 8 && i < 24 ? 0.9 : 0.1));

  it('moves a boundary onto the downbeat where the mix changes', () => {
    const out = refineSections([
      { start: 0, end: 17.3, label: "Intro" },
      { start: 17.3, end: 47, label: 'Chorus' },
      { start: 47, end: 64, label: 'Verse' },
    ], bars);
    expect(out.map((s) => s.start)).toEqual([0, 16, 48]);
    expect(out[1].end).toBe(48);
  });

  it('gives the loud start of an outro back to the section before it', () => {
    const out = refineSections([
      { start: 0, end: 16, label: 'Intro' },
      { start: 16, end: 32, label: 'Chorus' },
      { start: 32, end: 64, label: 'Outro' },
    ], bars);
    expect(out.find((s) => s.label === 'Outro')!.start).toBe(48);
    expect(out.find((s) => s.label === 'Chorus')!.end).toBe(48);
  });

  it('leaves an outro alone when it has no big energy step', () => {
    const flat = Array.from({ length: 32 }, (_, i) => bar(i, i < 24 ? 0.6 : 0.5));
    const out = refineSections([
      { start: 0, end: 32, label: 'Verse' },
      { start: 32, end: 64, label: 'Outro' },
    ], flat);
    expect(out[1].start).toBe(32);
  });
});
