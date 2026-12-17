import { describe, expect, it } from 'vitest';
import { BarFeatures } from '../songFeatures';
import { characterOf, detectEvents } from '../songStructure';

const bar = 60 / 128 * 4;
type Part = { n: number; low: number; mid: number; high: number; loudness: number; flux: number; rise?: boolean };
function song(parts: Part[]): BarFeatures[] {
  const out: BarFeatures[] = [];
  for (const part of parts) {
    for (let k = 0; k < part.n; k++) {
      const r = part.rise ? k / Math.max(1, part.n - 1) : 1;
      const i = out.length;
      out.push({ start: i * bar, end: (i + 1) * bar, beats: 4, low: part.low, mid: part.mid,
        high: part.rise ? 0.3 + 0.7 * r : part.high, loudness: part.rise ? 0.3 + 0.6 * r : part.loudness,
        flux: part.rise ? 0.3 + 0.7 * r : part.flux });
    }
  }
  return out;
}
const intro: Part = { n: 8, low: 0.05, mid: 0.3, high: 0.2, loudness: 0.1, flux: 0.2 };
const verse: Part = { n: 16, low: 0.7, mid: 0.4, high: 0.3, loudness: 0.4, flux: 0.8 };
const build: Part = { n: 8, low: 0.2, mid: 0.5, high: 0, loudness: 0, flux: 0, rise: true };
const drop: Part = { n: 16, low: 1, mid: 1, high: 0.9, loudness: 1, flux: 0.5 };
const breakdown: Part = { n: 8, low: 0.05, mid: 0.6, high: 0.05, loudness: 0.1, flux: 0.05 };
const outro: Part = { n: 8, low: 0.2, mid: 0.2, high: 0.1, loudness: 0.1, flux: 0.2 };

describe('drop, build and breakdown rules', () => {
  const bars = song([intro, verse, build, drop, breakdown, { ...build, n: 4 }, drop, outro]);
  const events = detectEvents(bars).map((e) => [e.kind, Math.round(e.start / bar), Math.round(e.end / bar)]);

  it('finds both drops on the right bar and not the verse entry', () => {
    expect(events.filter((e) => e[0] === 'drop').map((e) => e[1])).toEqual([32, 60]);
  });

  it('finds builds that end at their drop', () => {
    expect(events.filter((e) => e[0] === 'build')).toEqual([['build', 24, 32], ['build', 56, 60]]);
  });

  it('keeps the breakdown separate from the build that follows it', () => {
    expect(events.filter((e) => e[0] === 'breakdown')).toEqual([['breakdown', 48, 56]]);
  });

  it('proposes nothing on a flat song', () => {
    expect(detectEvents(song([{ ...verse, n: 40 }]))).toEqual([]);
  });
});

describe('section character', () => {
  it('separates rhythmic from melodic parts', () => {
    expect(characterOf(song([verse]))).toBe('rhythmic');
    expect(characterOf(song([breakdown]))).toBe('melodic');
  });
});

it('keeps two close drops separated by a fresh build', () => {
  const bars = song([build, { ...drop, n: 4 }, { ...build, n: 2 }, drop]);
  expect(detectEvents(bars).filter(e => e.kind === 'drop').map(e => Math.round(e.start / bar))).toEqual([8, 14]);
});
