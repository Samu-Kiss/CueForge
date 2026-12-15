import { describe, expect, it } from 'vitest';
import type { BeatGridPoint } from '../../../types/cueforge';
import { firstPointAtOrAfter, formatRulerTime, gridDensity, isShownBar, timeLabelStep } from '../rulerMath';

/** 120 BPM in 4/4: a beat every 0.5 s, a bar every 2 s. */
const grid: BeatGridPoint[] = Array.from({ length: 400 }, (_, i) => ({
  id: `b${i}`, timestampSeconds: 0.25 + i * 0.5, bar: Math.floor(i / 4) + 1, beat: (i % 4) + 1, bpm: 120,
}));

describe('ruler density', () => {
  it('labels every bar and draws beats when zoomed in', () => {
    // 10 s across 1000 px: a bar is 200 px, a beat 50 px.
    expect(gridDensity(grid, { startSeconds: 0, visibleDurationSeconds: 10, zoomFactor: 20 }, 1000)).toEqual({ barStep: 1, showBeats: true });
  });

  it('thins bar labels and hides beats on a whole song', () => {
    // 200 s across 1000 px: a bar is 10 px, so every 4th bar is labelled; beats are 2.5 px apart.
    expect(gridDensity(grid, { startSeconds: 0, visibleDurationSeconds: 200, zoomFactor: 1 }, 1000)).toEqual({ barStep: 4, showBeats: false });
  });

  it('labels bars 1, 5, 9… at a stride of 4', () => {
    const downbeats = grid.filter((p) => p.beat === 1).slice(0, 10);
    expect(downbeats.filter((p) => isShownBar(p, 4)).map((p) => p.bar)).toEqual([1, 5, 9]);
    expect(isShownBar(grid[1], 1)).toBe(false);
  });

  it('copes with an empty grid', () => {
    expect(gridDensity([], { startSeconds: 0, visibleDurationSeconds: 10, zoomFactor: 1 }, 1000)).toEqual({ barStep: 1, showBeats: false });
  });
});

describe('ruler time labels', () => {
  it('picks a step that keeps labels apart', () => {
    expect(timeLabelStep({ startSeconds: 0, visibleDurationSeconds: 180, zoomFactor: 1 }, 1200)).toBe(15);
    expect(timeLabelStep({ startSeconds: 0, visibleDurationSeconds: 4, zoomFactor: 40 }, 1200)).toBe(0.25);
  });

  it('formats minutes and seconds', () => {
    expect(formatRulerTime(75, 5)).toBe('1:15');
    expect(formatRulerTime(4.5, 0.5)).toBe('0:04.5');
    expect(formatRulerTime(0.25, 0.25)).toBe('0:00.25');
  });

  it('finds the first beat at or after a time', () => {
    expect(firstPointAtOrAfter(grid, 0)).toBe(0);
    expect(firstPointAtOrAfter(grid, 0.25)).toBe(0);
    expect(firstPointAtOrAfter(grid, 0.26)).toBe(1);
    expect(firstPointAtOrAfter(grid, 1e6)).toBe(grid.length);
  });
});
