import { describe, expect, it } from 'vitest';
import { beatThisMelFilterbank, beatThisSpectrogram, downmixMean } from '../beatThisFrontend';

// Reference values computed with librosa 0.11 (slaney mel, norm=None, periodic Hann,
// center reflect padding, |STFT|/sqrt(1024), log1p(1000x)), equivalent to beat_this's
// torchaudio front-end.
const sr = 22050;
function signal() {
  const x = new Float32Array(Math.floor(sr * 2.3));
  for (let n = 0; n < x.length; n++) {
    x[n] = 0.5 * Math.sin(2 * Math.PI * 440 * n / sr)
      + 0.3 * Math.sin(2 * Math.PI * 60 * n / sr) * (n % 5512 < 2000 ? 1 : 0)
      + 0.2 * Math.sin(2 * Math.PI * 3000 * n / sr + 0.5 * Math.sin(2 * Math.PI * 3 * n / sr));
  }
  return x;
}
const picks: [number, number, number][] = [[0, 0, 6.963090179949852], [0, 5, 5.340824344754082], [3, 20, 2.1341353434513466],
  [10, 64, 0.019558839163795295], [25, 100, 0.7895820518314477], [50, 127, 1.288579316532258],
  [114, 40, 1.5271783610260934], [17, 3, 5.407191089119823], [40, 90, 0.013848382318401239]];

describe('Beat This front-end', () => {
  it('builds the slaney mel filterbank used by torchaudio', () => {
    const fb = beatThisMelFilterbank();
    expect(fb.reduce((a, b) => a + b, 0)).toBeCloseTo(502.2056884765625, 3);
  });

  it('matches the reference log-mel spectrogram', () => {
    const { data, frames } = beatThisSpectrogram(signal());
    expect(frames).toBe(115);
    for (const [frame, mel, expected] of picks) {
      expect(data[frame * 128 + mel]).toBeCloseTo(expected, 3);
    }
  });

  it('downmixes by averaging channels', () => {
    expect(Array.from(downmixMean([new Float32Array([1, 0.5]), new Float32Array([0, -0.5])]))).toEqual([0.5, 0]);
  });
});
