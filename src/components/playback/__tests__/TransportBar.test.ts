import { describe, expect, it } from 'vitest';
import { barBeatAt } from '../TransportBar';
import type { BeatGridPoint } from '../../../types/cueforge';

const grid: BeatGridPoint[] = [0, 0.5, 1, 1.5, 2].map((t, i) => ({
  id: `b${i}`, timestampSeconds: t, bar: Math.floor(i / 4) + 1, beat: (i % 4) + 1, bpm: 120,
}));

describe('barBeatAt', () => {
  it('returns the bar and beat of the last grid point at or before the time', () => {
    expect(barBeatAt(grid, 0)).toEqual({ bar: 1, beat: 1 });
    expect(barBeatAt(grid, 1.2)).toEqual({ bar: 1, beat: 3 });
    expect(barBeatAt(grid, 9)).toEqual({ bar: 2, beat: 1 });
  });

  it('returns nothing before the first beat or without a grid', () => {
    expect(barBeatAt(grid.slice(1), 0.2)).toBeNull();
    expect(barBeatAt([], 3)).toBeNull();
  });
});
