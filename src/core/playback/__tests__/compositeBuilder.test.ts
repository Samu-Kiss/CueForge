import { describe, expect, it } from 'vitest';
import { buildCompositeSliced, CompositeCancelled } from '../compositeBuilder';
import { AudioStem, audioSamplesToWavBlob, mixStemsAudio } from '../../stemManager';
import { createWaveformDetail } from '../../waveformDetail';

function stem(id: string, data: Float32Array, extra: Partial<AudioStem> = {}): AudioStem {
  const audioBuffer = { sampleRate: 48000, length: data.length, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
  return { id, name: id, stemType: 'custom', audioBuffer, waveformPeaks: [], durationSeconds: data.length / 48000,
    volume: 1, muted: false, solo: false, color: '#fff', candidates: [], ...extra };
}
const noise = (n: number, seed: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.37 + seed) * 0.8);

describe('buildCompositeSliced', () => {
  const stems = [
    stem('a', noise(300_001, 1), { volume: 0.7 }),
    stem('b', noise(250_000, 2), { solo: true }),
    stem('c', noise(300_001, 3), { solo: true, volume: 1.5 }),
    stem('d', noise(100_000, 4), { muted: true }),
  ];

  it('matches the synchronous mix, waveform detail and WAV byte for byte', async () => {
    const composite = (await buildCompositeSliced(stems))!;
    const reference = mixStemsAudio(stems, 300_001);
    expect(composite.mixed).toEqual(reference);
    expect(composite.detail.levels).toEqual(createWaveformDetail([reference], 48000).levels);
    const [a, b] = await Promise.all([composite.wav.arrayBuffer(), audioSamplesToWavBlob(reference, 48000).arrayBuffer()]);
    expect(new Uint8Array(a)).toEqual(new Uint8Array(b));
  });

  it('stops when a newer rebuild supersedes it', async () => {
    const long = [stem('x', noise(3_000_000, 5))];
    await expect(buildCompositeSliced(long, () => true)).rejects.toBeInstanceOf(CompositeCancelled);
  });
});
