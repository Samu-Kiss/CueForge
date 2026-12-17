import { describe, expect, it } from 'vitest';
import pages from './fixtures/goliat-c.items.json';
import { parseChartPages } from '../chartParser';
import { alignToSequence, chartSequence } from '../chartAlignment';

// 140 BPM, 4/4: a bar is 60 / 140 * 4 s.
const bar = (60 / 140) * 4;
const at = (bars: number) => Number((bars * bar).toFixed(3));

describe('aligning the Goliat chart with detected sections', () => {
  const sequence = chartSequence(parseChartPages(pages));
  // What All-In-One might say: right boundaries, some wrong types, choruses split in phrases.
  const detected = [
    ['Intro', 0, 8], ['Instrumental', 8, 18], ['Verse', 18, 34], ['Chorus', 34, 42], ['Chorus', 42, 50],
    ['Verse', 50, 66], ['Chorus', 66, 82], ['Verse', 82, 90], ['Bridge', 90, 98], ['Instrumental', 98, 106],
    ['Bridge', 106, 114], ['Bridge', 114, 122], ['Outro', 122, 126],
  ].map(([label, a, b]) => ({ label: label as string, start: at(a as number), end: at(b as number) }));

  it('names every section from the chart in order', () => {
    const out = alignToSequence(detected, sequence, bar)!;
    expect(out.map((s) => s.label)).toEqual([
      'Hook', 'Hook', 'Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge 1', 'Bridge 1', 'Instrumental', 'Bridge 2', 'Bridge 2', 'Hook 2',
    ]);
    // "Puente pegue (2 Veces)" heard as one 8-bar section: two 4-bar passes.
    expect(out[1].start).toBe(at(4));
    // The first chorus's two phrases become one section; the audio's boundaries are kept.
    expect(out[4]).toEqual({ label: 'Chorus', start: at(34), end: at(50) });
    expect(out[out.length - 1].end).toBe(at(126));
  });

  it('skips a chart section the audio shows no boundary for', () => {
    const merged = detected.filter((_, i) => i !== 1).map((s, i) => (i === 0 ? { ...s, end: at(18) } : s));
    const out = alignToSequence(merged, sequence, bar)!;
    expect(out[0].start).toBe(0);
    expect(out.map((s) => s.label)).toContain('Verse 1');
    expect(out.length).toBe(12);
  });

  it('splits a repeated chart section the audio heard as one into equal passes on the bar lines', () => {
    const onePass = [
      { label: 'Intro', start: 0, end: at(16) },
      { label: 'Chorus', start: at(16), end: at(32) },
    ];
    const seq = [{ name: 'Hook', kind: 'Hook', repeats: 2 }, { name: 'Chorus', kind: 'Chorus', repeats: 1 }];
    const downbeats = Array.from({ length: 33 }, (_, i) => at(i));
    const out = alignToSequence(onePass, seq, bar, undefined, downbeats)!;
    expect(out).toEqual([
      { label: 'Hook', start: 0, end: at(8) },
      { label: 'Hook', start: at(8), end: at(16) },
      { label: 'Chorus', start: at(16), end: at(32) },
    ]);
  });

  it('leaves the sections alone when the chart is for another song', () => {
    const other = [{ name: 'Verse 1', kind: 'Verse', repeats: 1 }, { name: 'Chorus', kind: 'Chorus', repeats: 1 }];
    const edm = [['Intro', 0, 16], ['Build', 16, 24], ['Drop', 24, 40], ['Breakdown', 40, 56], ['Build', 56, 64], ['Drop', 64, 80], ['Outro', 80, 96]]
      .map(([label, a, b]) => ({ label: label as string, start: at(a as number), end: at(b as number) }));
    expect(alignToSequence(edm, other, bar)).toBeNull();
  });
});

describe('key changes from the chart', () => {
  it('marks the first pass of the section the chart announces the change for', () => {
    const sequence = [
      { name: 'Verse', kind: 'Verse', repeats: 1 },
      { name: 'Chorus', kind: 'Chorus', repeats: 2, keyChange: 'F#' },
      { name: 'Bridge', kind: 'Bridge', repeats: 1, keyChange: 'Ab' },
    ];
    const detected = [['Verse', 0, 8], ['Chorus', 8, 16], ['Chorus', 16, 24], ['Bridge', 24, 32]]
      .map(([label, a, b]) => ({ label: label as string, start: at(a as number), end: at(b as number) }));
    const out = alignToSequence(detected, sequence, bar)!;
    expect(out.map((s) => [s.label, (s as { keyChange?: string }).keyChange ?? null])).toEqual([
      ['Verse', null], ['Chorus', 'F#'], ['Chorus', null], ['Bridge', 'Ab'],
    ]);
  });
});
