import { describe, expect, it } from 'vitest';
import { modelFailureMessage, toBeatGridPoints, toStructureCandidates } from '../musicAnalysisClient';
import type { SongAnalysis } from '../musicAnalysis';

const analysis: SongAnalysis = {
  durationSeconds: 120, bpm: 128, beats: [], downbeats: [], beatsPerBar: 4, bars: [],
  grid: [0, 0.46875, 0.9375, 1.40625, 1.875].map((time, i) => ({ time, bar: Math.floor(i / 4) + 1, beatInBar: (i % 4) + 1, interpolated: false })),
  sections: [
    { start: 0, end: 0.5, label: 'Silence', character: 'quiet', energy: 0 },
    { start: 0.5, end: 30, label: 'Intro', character: 'melodic', energy: 0.2 },
    { start: 30, end: 60, label: 'Verse', character: 'rhythmic', energy: 0.6 },
    { start: 60, end: 120, label: 'Chorus', character: 'mixed', energy: 0.9 },
  ],
  events: [
    { kind: 'build', start: 45, end: 60, confidence: 0.8, reason: 'Bass held back.' },
    { kind: 'drop', start: 60.02, end: 64, confidence: 0.9, reason: 'Bass jumps.' },
  ],
};

describe('model analysis conversion', () => {
  it('turns the grid into bar/beat points with local tempo', () => {
    const points = toBeatGridPoints(analysis);
    expect(points.map((p) => [p.bar, p.beat])).toEqual([[1, 1], [1, 2], [1, 3], [1, 4], [2, 1]]);
    expect(points[2].bpm).toBeCloseTo(128, 0);
  });

  it('gives every section a cue, folding a drop into the section it starts', () => {
    const labels = toStructureCandidates(analysis).map((c) => [c.timestampSeconds, c.suggestedLabel]);
    expect(labels).toEqual([
      [0.5, 'Intro (suggested)'],
      [30, 'Verse (suggested)'],
      [45, 'Build (suggested)'],
      [60, 'Chorus · Drop (suggested)'],
    ]);
  });
});

describe('modelFailureMessage', () => {
  it('explains a failed download instead of showing the raw fetch error', () => {
    const message = modelFailureMessage(new TypeError('Failed to fetch'));
    expect(message).toContain('could not be downloaded');
    expect(message).not.toContain('Failed to fetch');
  });
  it('keeps other errors', () => {
    expect(modelFailureMessage(new Error('WebGPU stalled'))).toContain('WebGPU stalled');
  });
});
