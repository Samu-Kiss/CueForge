import { describe, expect, it } from 'vitest';
import { alignSectionsToVocals, rmsEnvelope, vocalEntries } from '../vocalPickups';

const fps = 50;
/** Envelope with singing (0.3) inside the given [start, end) spans, light bleed (0.005) elsewhere. */
function env(duration: number, spans: [number, number][]) {
  const values = new Float32Array(duration * fps).fill(0.005);
  for (const [a, b] of spans) for (let i = Math.round(a * fps); i < Math.round(b * fps); i++) values[i] = 0.3;
  return { fps, values };
}
// 120 BPM in 4/4: beats every 0.5 s, bars every 2 s.
const beats = Array.from({ length: 121 }, (_, i) => i * 0.5);

describe('vocal entries', () => {
  it('finds the voice coming in after silence, not every word', () => {
    const entries = vocalEntries(env(60, [[9, 20], [20.2, 30], [41, 55]]));
    expect(entries).toHaveLength(2);
    expect(entries[0]).toBeCloseTo(9, 1);
    expect(entries[1]).toBeCloseTo(41, 1);
  });

  it('measures RMS per frame', () => {
    const samples = new Float32Array(44100).fill(0.5);
    const e = rmsEnvelope(samples, 44100, 50);
    expect(e.values.length).toBe(50);
    expect(e.values[10]).toBeCloseTo(0.5, 5);
  });
});

describe('section starts follow the singer', () => {
  const sections = [
    { start: 0, end: 8, label: 'Intro' },
    { start: 8, end: 24, label: 'Verse' },
    { start: 24, end: 40, label: 'Chorus' },
    { start: 40, end: 60, label: 'Bridge' },
  ];

  it('moves a start to a late entry on beat 3 and to a pickup before the bar', () => {
    const out = alignSectionsToVocals(sections, [9, 39], beats, 4);
    expect(out[1].start).toBe(9); // two beats after the bar line
    expect(out[0].end).toBe(9);
    expect(out[3].start).toBe(39); // two-beat pickup into the bridge
    expect(out[2].end).toBe(39);
    expect(out[2].start).toBe(24); // no entry near the chorus: stays on the bar
  });

  it('snaps to the nearest beat and ignores entries more than a bar away', () => {
    const out = alignSectionsToVocals(sections, [8.97, 27.5], beats, 4);
    expect(out[1].start).toBe(9);
    expect(out[2].start).toBe(24);
  });
});
