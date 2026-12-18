import { describe, expect, it } from 'vitest';
import { copyCues, pasteCues, uniqueCueName } from '../cueClipboard';
import type { Marker } from '../../types/cueforge';

const cue = (id: string, t: number, label: string, extra: Partial<Marker> = {}): Marker => ({
  id, label, timestampSeconds: t, category: 'Hit', origin: 'analysis', confirmed: true, exportEnabled: true,
  fadeInSeconds: 0.5, delaySeconds: 0.1, ...extra,
});

describe('copy and paste cues', () => {
  const markers = [cue('a', 10, 'Kick Pulse', { analysisLabel: 'Kick Hit', comment: 'Strobe' }), cue('b', 12.5, 'Snare Hit'), cue('c', 30, 'Drop')];

  it('pastes at the playhead keeping the spacing, with new ids, free names and every property', () => {
    const clip = copyCues(markers, new Set(['b', 'a']))!;
    const pasted = pasteCues(clip, 60, markers, 120);
    expect(pasted.map((m) => m.timestampSeconds)).toEqual([60, 62.5]);
    expect(pasted.map((m) => m.label)).toEqual(['Kick Pulse 2', 'Snare Hit 2']);
    expect(pasted[0]).toMatchObject({ analysisLabel: 'Kick Hit', comment: 'Strobe', fadeInSeconds: 0.5, delaySeconds: 0.1, category: 'Hit' });
    expect(new Set([...markers, ...pasted].map((m) => m.id)).size).toBe(5);
  });

  it('leaves out cues that would land past the end of the song', () => {
    const clip = copyCues(markers, new Set(['a', 'c']))!;
    expect(pasteCues(clip, 110, markers, 120).map((m) => m.timestampSeconds)).toEqual([110]);
  });

  it('copies nothing when nothing is chosen', () => {
    expect(copyCues(markers, new Set())).toBeNull();
  });

  it('numbers names that are taken', () => {
    expect(uniqueCueName('Drop', new Set(['drop', 'drop 2']))).toBe('Drop 3');
    expect(uniqueCueName('Drop 2', new Set(['drop', 'drop 2']))).toBe('Drop 3');
    expect(uniqueCueName('Intro', new Set(['drop']))).toBe('Intro');
  });
});
