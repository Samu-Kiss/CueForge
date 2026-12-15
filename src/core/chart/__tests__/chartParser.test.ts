import { describe, expect, it } from 'vitest';
import pages from './fixtures/goliat-c.items.json';
import { isChordLine, parseChartPages, parseRepeats, tidy } from '../chartParser';

describe('chart parser', () => {
  it('reads the Planning Center Goliat chart', () => {
    const chart = parseChartPages(pages);
    expect(chart).toMatchObject({ title: 'Goliat', key: 'C', bpm: 140, beatsPerBar: 4 });
    const summary = chart.sections.map((s) => [s.name, s.label, s.repeats, s.bars ?? null, s.reference]);
    expect(summary).toEqual([
      ['Puente pegue', 'Hook', 2, null, false],
      ['Intro', 'Intro', 1, 10, false],
      ['Verso 1', 'Verse 1', 1, null, false],
      ['Coro', 'Chorus', 1, null, false],
      ['Verso 2', 'Verse 2', 1, null, false],
      ['Coro', 'Chorus', 1, null, true],
      ['Puente 1', 'Bridge 1', 2, null, false],
      ['Instrumental', 'Instrumental', 1, 8, false],
      ['Puente 2', 'Bridge 2', 2, null, false],
      ['Frase pegue', 'Hook 2', 1, 2, false],
    ]);
    expect(chart.sections[2].lyrics[0]).toBe('No importa qué tan grande es mi problema');
    expect(chart.sections[2].chords).toBe(8);
  });

  it('understands the usual ways of writing repeats', () => {
    for (const text of ['Coro (2 Veces)', 'Coro x2', 'Coro 2x', 'Coro (x2)', 'Coro ×2', 'Coro 2 times']) {
      expect(parseRepeats(text)).toEqual({ rest: 'Coro', repeats: 2 });
    }
    expect(parseRepeats('Verso 1')).toEqual({ rest: 'Verso 1', repeats: 1 });
  });

  it('tells chord lines from lyrics', () => {
    expect(isChordLine('C G Am F')).toBe(true);
    expect(isChordLine('C/E G/B Dsus4 F#m7 Bbmaj7')).toBe(true);
    expect(isChordLine('Dios es más grande')).toBe(false);
    expect(tidy('No.importa.qué..tan')).toBe('No importa qué tan');
  });
});
