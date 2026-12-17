import { describe, expect, it } from 'vitest';
import { detectMoments, estimateKey } from '../detectMoments';
import { ENVELOPE_SR, envelopesFromMix, envelopesFromStems, toEnvelopeRate } from '../sourceEnvelopes';
import { BAR, BEAT, synthSong } from './synthSong';

const song = synthSong();
const near = (moments: { time: number; kind: string }[], kind: string, time: number, tolerance = 0.15) =>
  moments.some((m) => m.kind === kind && Math.abs(m.time - time) <= tolerance);

describe('musical moments from stems', () => {
  const env = envelopesFromStems({ drums: song.drums, bass: song.bass, other: song.other, vocals: song.vocals });
  const moments = detectMoments(env, song.beats, 4);

  it('finds the drums, the bass and the vocals coming in', () => {
    expect(near(moments, 'entry', 4 * BAR)).toBe(true);
    expect(near(moments, 'entry', 6 * BAR)).toBe(true);
    // The voice comes in while the band plays.
    expect(near(moments, 'entry', 8 * BAR + 0.04, 0.05)).toBe(true);
  });
  it('finds the stop and the return into the drop', () => {
    expect(near(moments, 'stop', 15 * BAR + 2 * BEAT)).toBe(true);
    expect(near(moments, 'return', 16 * BAR)).toBe(true);
  });
  it('finds the drums doubling their speed in the build', () => {
    expect(near(moments, 'double-time', 14 * BAR, BAR / 2)).toBe(true);
    expect(near(moments, 'double-time', 15 * BAR, BAR / 2)).toBe(true);
  });
  it('finds the snare roll into bar 12, where it starts', () => {
    expect(near(moments, 'roll', 11 * BAR + BEAT, 0.05)).toBe(true);
  });
  it('places entries on the attack, not on the grid', () => {
    // The singer comes in 40 ms after the beat.
    const vocals = moments.find((m) => m.kind === 'entry' && /Vocals/.test(m.label));
    expect(vocals && Math.abs(vocals.time - (8 * BAR + 0.04))).toBeLessThan(0.03);
  });
  it('names the kick on the drum entry and the crash on the drop', () => {
    expect(moments.find((m) => m.kind === 'entry' && Math.abs(m.time - 4 * BAR) < 0.05)?.label).toBe('Drums in · Kick');
    expect(moments.find((m) => Math.abs(m.time - 16 * BAR) < 0.05)?.label).toBe('Back in · Crash');
    expect(moments.filter((m) => m.kind === 'crash')).toHaveLength(0);
  });
  it('finds the key change', () => {
    expect(moments.some((m) => m.kind === 'key-change' && Math.abs(m.time - 24 * BAR) < 0.05 && /C → D/.test(m.label))).toBe(true);
  });
  it('does not flood the song', () => {
    expect(moments.length).toBeLessThanOrEqual(10);
  });
});

describe('musical moments with transcribed drum hits (ADTOF)', () => {
  const env = envelopesFromStems({ drums: song.drums, bass: song.bass, other: song.other, vocals: song.vocals });
  // A transcription a few ms late, as a model would place them.
  env.drumHits = Object.fromEntries(Object.entries(song.hits).map(([k, v]) => [k, v.map((t) => t + 0.008)]));
  const moments = detectMoments(env, song.beats, 4);
  it('puts the drum entry on the first transcribed hit and names it', () => {
    const entry = moments.find((m) => m.kind === 'entry' && /Drums/.test(m.label));
    expect(entry?.time).toBeCloseTo(4 * BAR + 0.008, 3);
    expect(entry?.label).toBe('Drums in · Kick');
  });
  it('finds the roll and the crash from the hits', () => {
    expect(near(moments, 'roll', 11 * BAR + BEAT, 0.02)).toBe(true);
    expect(moments.find((m) => Math.abs(m.time - 16 * BAR) < 0.05)?.label).toBe('Back in · Crash');
  });
  it('does not call a ride pattern a crash, only the hit that opens it', () => {
    const ride = { ...env, drumHits: { ...env.drumHits, cymbal: song.beats.slice(65, 96) } };
    const crashed = detectMoments({ ...ride, sources: { ...env.sources, cymbals: undefined } }, song.beats, 4).filter((m) => m.kind === 'crash' || /Crash/.test(m.label));
    expect(crashed.map((m) => m.time)).toEqual([song.beats[65]]);
  });
});

describe('musical moments from the mix only', () => {
  const mix = new Float32Array(song.drums.length);
  for (let i = 0; i < mix.length; i++) mix[i] = song.drums[i] + song.bass[i] + song.other[i];
  const moments = detectMoments(envelopesFromMix(mix), song.beats, 4);
  it('still finds the big ones', () => {
    expect(near(moments, 'entry', 4 * BAR)).toBe(true);
    expect(near(moments, 'return', 16 * BAR)).toBe(true);
  });
});

describe('key estimate', () => {
  it('names C major from its scale', () => {
    const chroma = [1, 0, 0.8, 0, 0.9, 0.6, 0, 1, 0, 0.6, 0, 0.5];
    const key = estimateKey(chroma);
    expect(key.scale).toBe(0);
  });
});

describe('envelope rate', () => {
  it('keeps the timing of 48 kHz audio (a click at 60 s stays at 60 s)', () => {
    const rate = 48000;
    const wave = new Float32Array(rate * 61);
    wave[rate * 60] = 1;
    const out = toEnvelopeRate(wave, rate);
    expect(out.length).toBe(Math.floor((rate * 61) / (rate / ENVELOPE_SR)));
    expect(Math.abs(out.findIndex((v) => v > 0) / ENVELOPE_SR - 60)).toBeLessThan(0.001);
  });
});
