import { describe, expect, it } from 'vitest';
import { sliceChannels, trimBeatGrid, trimMarkers, trimSections, wavFromChannels } from '../audioTrim';
import type { BeatGridPoint, Marker } from '../../types/cueforge';

const range = { start: 2, end: 10 };

describe('trimming the song', () => {
  it('cuts every channel to the same samples', () => {
    const left = Float32Array.from({ length: 100 }, (_, i) => i);
    const [a, b] = sliceChannels([left, left.map((v) => -v)], 10, range);
    expect(Array.from(a.slice(0, 3))).toEqual([20, 21, 22]);
    expect(a.length).toBe(80);
    expect(b[0]).toBe(-20);
  });
  it('moves cues with the cut and drops the ones cut away', () => {
    const marker = (id: string, t: number) => ({ id, label: id, timestampSeconds: t }) as Marker;
    expect(trimMarkers([marker('a', 1), marker('b', 2.5), marker('c', 11)], range).map((m) => [m.id, m.timestampSeconds])).toEqual([['b', 0.5]]);
  });
  it('counts bars from the first bar left', () => {
    const grid = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `${i}`, timestampSeconds: i * 1, bar: Math.floor(i / 2) + 1, beat: (i % 2) + 1, bpm: 60 }) as BeatGridPoint);
    expect(trimBeatGrid(grid, range).map((p) => [p.timestampSeconds, p.bar, p.beat])).toEqual([[0, 1, 1], [1, 1, 2], [2, 2, 1], [3, 2, 2]]);
  });
  it('keeps the part of a section the cut goes through', () => {
    expect(trimSections([{ start: 0, end: 4, label: 'Intro' }, { start: 4, end: 12, label: 'Verse' }], range))
      .toEqual([{ start: 0, end: 2, label: 'Intro' }, { start: 2, end: 8, label: 'Verse' }]);
  });
  it('writes a stereo WAV', async () => {
    const wav = wavFromChannels([new Float32Array([0, 1]), new Float32Array([0, -1])], 48000);
    const view = new DataView(await wav.arrayBuffer());
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getInt16(44 + 4, true)).toBe(0x7fff);
    expect(view.getInt16(44 + 6, true)).toBe(-0x8000);
  });
});

describe('trim times', () => {
  it('reads m:ss.ss and seconds', async () => {
    const { parseTime, formatTime } = await import('../../components/tabs/TrimPanel');
    expect(parseTime('1:05.25')).toBe(65.25);
    expect(parseTime('12,5')).toBe(12.5);
    expect(parseTime('abc')).toBeNull();
    expect(formatTime(65.253)).toBe('1:05.253');
    expect(formatTime(59.9999)).toBe('1:00.00');
    expect(formatTime(65.25)).toBe('1:05.25');
  });
});
