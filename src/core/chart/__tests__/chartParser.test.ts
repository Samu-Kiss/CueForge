import { describe, expect, it } from 'vitest';
import pages from './fixtures/goliat-c.items.json';
import grandeEres from './fixtures/grande-eres-ab-gb.items.json';
import { isChordLine, keyChangeLine, parseBarCount, parseChartPages, parseRepeats, tidy } from '../chartParser';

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

  it('reads key changes as announcements for the next section, not as sections (Grande Eres, Ab-Gb)', () => {
    const chart = parseChartPages(grandeEres);
    expect(chart).toMatchObject({ title: 'Grande Eres', key: 'Ab-Gb', bpm: 130, beatsPerBar: 4 });
    expect(chart.sections.some((s) => /key/i.test(s.name))).toBe(false);
    const summary = chart.sections.map((s) => [s.label, s.repeats, s.bars ?? null, s.keyChange ?? null]);
    expect(summary).toEqual([
      ['Ambient', 1, 3, null],
      ['Intro', 1, 4, null],
      ['Verse', 1, null, null],
      ['Pre-Chorus', 1, null, null],
      ['Chorus', 1, null, 'F#'],
      ['Instrumental', 2, 4, 'Ab'],
      ['Verse', 1, null, null],
      ['Pre-Chorus', 1, null, null],
      ['Chorus', 2, null, 'F#'],
      ['Instrumental 2', 1, 4, 'Ab'],
      ['Bridge', 1, null, null],
      ['Hook', 1, null, null],
      ['Chorus', 2, null, 'F#'],
      ['Outro', 1, 1, null],
    ]);
  });

  it('recognises the usual ways of announcing a key change', () => {
    expect(keyChangeLine('KEY F#')).toEqual({ to: 'F#' });
    expect(keyChangeLine('Tono: Bb')).toEqual({ to: 'Bb' });
    expect(keyChangeLine('Modulación a D')).toEqual({ to: 'D' });
    expect(keyChangeLine('Cambio de tono')).toEqual({ to: '' });
    expect(keyChangeLine('Sube 1/2 tono')).toEqual({ to: '' });
    expect(keyChangeLine('Key change → E')).toEqual({ to: 'E' });
    expect(keyChangeLine('Grande eres, vives para siempre')).toBeNull();
    expect(keyChangeLine('D#m B F# C#')).toBeNull();
    expect(keyChangeLine('CORO')).toBeNull();
  });

  it('reads bars written in a heading', () => {
    expect(parseBarCount('AMBIENTE (3 compases)')).toEqual({ rest: 'AMBIENTE', bars: 3 });
    expect(parseBarCount('Intro 4 bars')).toEqual({ rest: 'Intro', bars: 4 });
    expect(parseBarCount('Coro')).toEqual({ rest: 'Coro' });
  });

  it('puts a key change in a heading on that section', () => {
    const items = [
      { str: 'CORO', x: 36, y: 700 }, { str: 'C G', x: 36, y: 690 }, { str: 'Letra uno', x: 36, y: 680 },
      { str: 'CORO FINAL (Sube 1/2 tono)', x: 36, y: 660 }, { str: 'Db Ab', x: 36, y: 650 }, { str: 'Letra dos', x: 36, y: 640 },
    ];
    const chart = parseChartPages([{ items, width: 612 }]);
    expect(chart.sections.map((s) => [s.name, s.keyChange ?? null])).toEqual([['Coro', null], ['Coro final', '']]);
  });
});
