"""All-In-One's input features without madmom (which does not install on current Python).

Re-implements madmom's chain FramedSignal(2048, fps=100) -> STFT (Hann) -> logarithmic
filterbank (12 bands/octave, 30-17000 Hz, normalised, unique) -> log10(1 + x), for 44.1 kHz
mono input. tests/test_spectrogram.py checks it against madmom where madmom is available.
"""

import numpy as np

SAMPLE_RATE = 44100
FRAME_SIZE = 2048
HOP_SIZE = 441


def _log_frequencies(bands_per_octave=12, fmin=30.0, fmax=17000.0, fref=440.0):
  left = np.floor(np.log2(float(fmin) / fref) * bands_per_octave)
  right = np.ceil(np.log2(float(fmax) / fref) * bands_per_octave)
  freqs = fref * 2.0 ** (np.arange(left, right) / float(bands_per_octave))
  return freqs[np.searchsorted(freqs, fmin):np.searchsorted(freqs, fmax, 'right')]


def _frequencies_to_bins(freqs, bin_freqs):
  indices = bin_freqs.searchsorted(freqs)
  indices = np.clip(indices, 1, len(bin_freqs) - 1)
  left = bin_freqs[indices - 1]
  right = bin_freqs[indices]
  indices -= freqs - left < right - freqs
  return np.unique(indices)


def log_filterbank(num_fft_bins=FRAME_SIZE // 2, sample_rate=SAMPLE_RATE, bands_per_octave=12, fmin=30.0, fmax=17000.0):
  bin_freqs = np.fft.fftfreq(num_fft_bins * 2, 1.0 / sample_rate)[:num_fft_bins]
  bins = _frequencies_to_bins(_log_frequencies(bands_per_octave, fmin, fmax), bin_freqs)
  fb = []
  for start, center, stop in zip(bins[:-2], bins[1:-1], bins[2:]):
    if stop - start < 2:
      center, stop = start, start + 1
    filt = np.zeros(num_fft_bins, dtype=np.float32)
    # Triangular filter: rising start..center, falling center..stop (madmom TriangularFilter).
    rise = center - start
    fall = stop - center
    if rise > 0:
      filt[start:center] = np.linspace(0, 1, rise, endpoint=False)
    if fall > 0:
      filt[center:stop] = np.linspace(1, 0, fall, endpoint=False)
    else:
      filt[center] = 1
    filt /= filt.sum()
    fb.append(filt)
  return np.stack(fb, axis=1)  # (bins, bands)


_FILTERBANK = None


def spectrogram(signal: np.ndarray) -> np.ndarray:
  """(frames, 81) log-filtered magnitude spectrogram of a mono float signal at 44.1 kHz."""
  global _FILTERBANK
  if _FILTERBANK is None:
    _FILTERBANK = log_filterbank()
  x = np.asarray(signal, dtype=np.float32)
  num_frames = int(np.ceil(len(x) / float(HOP_SIZE)))
  pad = FRAME_SIZE // 2
  padded = np.concatenate([np.zeros(pad, np.float32), x, np.zeros(FRAME_SIZE, np.float32)])
  idx = np.arange(num_frames)[:, None] * HOP_SIZE + np.arange(FRAME_SIZE)[None, :]
  window = np.hanning(FRAME_SIZE).astype(np.float32)
  out = np.empty((num_frames, _FILTERBANK.shape[1]), dtype=np.float32)
  for s in range(0, num_frames, 2048):  # chunks keep memory flat on long songs
    frames = padded[idx[s:s + 2048]] * window
    mag = np.abs(np.fft.rfft(frames, axis=1)[:, :FRAME_SIZE // 2]).astype(np.float32)
    out[s:s + 2048] = np.log10(mag @ _FILTERBANK + 1.0)
  return out
