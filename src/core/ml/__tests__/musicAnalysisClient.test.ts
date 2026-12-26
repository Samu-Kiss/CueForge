import { describe, expect, it } from 'vitest';
import { describeStatus, modelFailureMessage, placeKeyChanges, toBeatGridPoints, toStructureCandidates } from '../musicAnalysisClient';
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

describe('placeKeyChanges', () => {
  const sections = [
    { start: 0, end: 30, label: 'Verse', character: 'rhythmic' as const, energy: 0.5 },
    { start: 30, end: 60, label: 'Chorus', character: 'mixed' as const, energy: 0.9, keyChange: 'F#' },
    { start: 60, end: 90, label: 'Bridge', character: 'melodic' as const, energy: 0.4, keyChange: '' },
  ];
  const keyChange = (time: number) => ({ time, kind: 'key-change' as const, source: 'melody' as const, level: 1 as const, label: 'Key change Ab → F#', reason: 'Heard.', strength: 0.8 });
  const timing = { bpm: 120, beatsPerBar: 4 }; // bars of 2 s

  it('moves a heard key change to the section the chart marks', () => {
    const out = placeKeyChanges([keyChange(33.9)], sections, timing);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ time: 30, kind: 'key-change' });
    expect(out[0].reason).toMatch(/chart announces/);
  });
  it('adds the key change the chart announces when none was heard', () => {
    const out = placeKeyChanges([], sections, timing);
    expect(out.map((m) => [m.time, m.label])).toEqual([[30, 'Key change → F#'], [60, 'Key change']]);
  });
  it('snaps a heard key change within two bars to the section start', () => {
    const out = placeKeyChanges([keyChange(26.5)], sections.map(({ keyChange: _k, ...s }) => s), timing);
    expect(out[0].time).toBe(30);
  });
});

describe('describeStatus', () => {
  it('says where the sections come from when the local server runs', () => {
    expect(describeStatus({ phase: 'analyzing', stage: 'sections', fraction: 0.5, backend: 'wasm', server: 'NVIDIA T500', localPhase: 'structure' })).toBe('Finding sections with All-In-One · Local server (NVIDIA T500)');
    expect(describeStatus({ phase: 'analyzing', stage: 'beats', fraction: 0.5, backend: 'wasm', server: 'NVIDIA T500' })).toBe('Tracking beats · Browser CPU');
    expect(describeStatus({ phase: 'analyzing', stage: 'sections', fraction: 0, localPhase: 'fallback', server: 'NVIDIA T500' })).toMatch(/LinkSeg in the browser/);
    expect(describeStatus({ phase: 'analyzing', stage: 'sections', fraction: 0.4, localPhase: 'separating', server: 'CPU' })).toBe('Separating tracks · Local server (CPU)');
  });
});

it('passes the instrument through to the review list',()=>{
  const result = toStructureCandidates({...analysis, moments:[
    {time:12,kind:'solo',source:'melody',sourceName:'Guitar',label:'Guitar lead',reason:'Lead',level:1,strength:0.8},
    {time:22,kind:'roll',source:'drums',label:'Roll',reason:'Roll',level:1,strength:0.8},
  ]});
  expect(result.filter(c=>c.id.startsWith('ml:moment:')).map(c=>c.sourceStemName)).toEqual(['Guitar','Drums']);
});
