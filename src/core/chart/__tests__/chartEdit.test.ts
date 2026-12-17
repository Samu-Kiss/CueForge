import { describe, expect, it } from 'vitest';
import { blankSection, sanitizeChart } from '../chartEdit';

describe('sanitizeChart', () => {
  it('keeps a valid chart and its key changes, including an unknown new key', () => {
    const chart = { title: 'Song', key: 'G', bpm: 120, beatsPerBar: 4, sections: [
      { ...blankSection('Intro'), bars: 8 },
      { ...blankSection('Chorus'), repeats: 2, keyChange: '' },
      { ...blankSection('Outro'), keyChange: 'A' },
    ] };
    expect(sanitizeChart(JSON.parse(JSON.stringify(chart)))).toEqual(chart);
  });

  it('drops what a saved file should not carry', () => {
    const chart = sanitizeChart({ title: 3, bpm: 'fast', beatsPerBar: 40, sections: [
      null, { label: '   ' }, { name: 'Verso 1', kind: 'Verse', repeats: 99, bars: -2, lyrics: ['a', 7] },
    ] });
    expect(chart).toEqual({ sections: [{ name: 'Verso 1', label: 'Verso 1', kind: 'Verse', repeats: 1, chords: 0, lyrics: ['a'], reference: false }] });
  });

  it('is undefined for anything without sections', () => {
    expect(sanitizeChart(undefined)).toBeUndefined();
    expect(sanitizeChart({ sections: [] })).toBeUndefined();
    expect(sanitizeChart('chart')).toBeUndefined();
  });
});
