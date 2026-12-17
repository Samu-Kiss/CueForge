import { expect, it } from 'vitest';
import { detectMoments } from '../detectMoments';
import { envelopesFromStems, ENVELOPE_SR as sr } from '../sourceEnvelopes';
import { rmsEnvelope, vocalEntries } from '../../vocalPickups';

const beats = Array.from({ length: 128 }, (_, i) => i / 2);
function phrase(seconds: number, hz = 440) {
  const audio = new Float32Array(64 * sr);
  for (let i = 8 * sr; i < (8 + seconds) * sr; i++) audio[i] = 0.5 * Math.sin(2 * Math.PI * hz * i / sr);
  return audio;
}
it('keeps a short vocal pickup in a mostly instrumental song', () => {
  expect(vocalEntries(rmsEnvelope(phrase(2), sr))).toContainEqual(expect.closeTo(8, 1));
});
it('keeps a single bar of drums in a long break', () => {
  const drums = phrase(2, 65);
  for (let i = 0; i < drums.length; i++) drums[i] *= Math.exp(-30 * ((i / sr) % 0.5));
  const moments = detectMoments(envelopesFromStems({ drums }), beats, 4);
  expect(moments.find(m => m.kind === 'entry')?.time).toBeCloseTo(8, 1);
});
it('does not announce a melody entry for isolated singing', () => {
  const env = envelopesFromStems({ vocals: phrase(8), other: phrase(0) });
  expect(detectMoments(env, beats, 4).filter(m => m.kind === 'entry').map(m => m.label)).toEqual(['Vocals in']);
});

it('names a mid-band drum attack without transcription', () => {
  const drums = phrase(8, 330);
  for (let i = 0; i < drums.length; i++) drums[i] *= Math.exp(-30 * ((i / sr) % 0.5));
  expect(detectMoments(envelopesFromStems({ drums }), beats, 4).find(m => m.kind === 'entry')?.label).toMatch(/Snare/);
});
