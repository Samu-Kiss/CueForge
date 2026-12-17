import { describe, expect, it } from 'vitest';
import { detectMoments } from '../detectMoments';
import { envelopesFromStems } from '../sourceEnvelopes';
import { BAR, BEAT, Track, hits } from './synthSong';

/**
 * Bars 0-7 a groove (kick on every beat, snare on 2 and 4, eighth hats) under a soft pad; bar 6 opens
 * with a band hit (kick, snare and a crash together). Bars 8-15 a louder half-time drop (kick on 1,
 * snare on 3). Bars 16-23 back to the groove, quieter.
 */
function halfTimeSong() {
  for (const list of Object.values(hits)) list.length = 0;
  const bars = 24;
  const seconds = bars * BAR + 1;
  const drums = new Track(seconds), bass = new Track(seconds), other = new Track(seconds);
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR;
    const drop = b >= 8 && b < 16;
    if (drop) {
      drums.kick(t0); drums.snare(t0 + 2 * BEAT, 0.6);
      for (let k = 0; k < 4; k++) drums.hat(t0 + k * BEAT);
    } else {
      for (let k = 0; k < 4; k++) { drums.kick(t0 + k * BEAT); if (k % 2) drums.snare(t0 + k * BEAT); drums.hat(t0 + k * BEAT + BEAT / 2); }
    }
    if (b === 6 || b === 8) drums.crash(t0);
    if (b === 6) drums.snare(t0, 0.6);
    const g = drop ? 0.25 : 0.06;
    for (const f of [261.6, 329.6, 392]) other.tone(t0, f, BAR, g);
    for (let k = 0; k < 4; k++) bass.tone(t0 + k * BEAT, 65.4, BEAT * 0.8, drop ? 0.6 : 0.2);
  }
  return { drums: drums.data, bass: bass.data, other: other.data, beats: Array.from({ length: bars * 4 }, (_, i) => i * BEAT),
    hits: { kick: [...hits.kick], snare: [...hits.snare], hihat: [...hits.hihat], cymbal: [...hits.cymbal] } };
}

describe('half time and double time', () => {
  const song = halfTimeSong();
  for (const transcribed of [false, true]) {
    const env = envelopesFromStems({ drums: song.drums, bass: song.bass, other: song.other });
    if (transcribed) env.drumHits = song.hits;
    const moments = detectMoments(env, song.beats, 4);
    const label = transcribed ? 'with transcribed hits' : 'from the drum bands';
    it(`calls a louder half-time a drop, ${label}`, () => {
      const drop = moments.find((m) => Math.abs(m.time - 8 * BAR) < BAR / 2 && (m.kind === 'drop' || /Drop/.test(m.label)));
      expect(drop?.label).toMatch(/Drop · Half time/);
      expect(moments.some((m) => m.kind === 'half-time' && Math.abs(m.time - 8 * BAR) < BAR)).toBe(false);
    });
    it(`does not call a band hit double time, ${label}`, () => {
      expect(moments.filter((m) => m.kind === 'double-time' && m.label === 'Double time')).toEqual([]);
      // Leaving the half time is the groove coming back, a finer suggestion.
      expect(moments.find((m) => m.kind === 'double-time' && Math.abs(m.time - 16 * BAR) < BAR / 2)?.label ?? 'Full time').toBe('Full time');
    });
  }
});
