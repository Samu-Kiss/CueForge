import numpy as np
import pytest
from cueforge_analysis.spectrogram import spectrogram

madmom = pytest.importorskip('madmom')


def test_matches_madmom():
  from madmom.audio.signal import FramedSignalProcessor, Signal
  from madmom.audio.stft import ShortTimeFourierTransformProcessor
  from madmom.processors import SequentialProcessor
  from madmom.audio.spectrogram import FilteredSpectrogramProcessor, LogarithmicSpectrogramProcessor
  rng = np.random.default_rng(0)
  t = np.arange(44100 * 3) / 44100
  x = (0.3 * np.sin(2 * np.pi * 220 * t) + 0.05 * rng.standard_normal(t.size)).astype(np.float32)
  proc = SequentialProcessor([
    FramedSignalProcessor(frame_size=2048, fps=100), ShortTimeFourierTransformProcessor(),
    FilteredSpectrogramProcessor(num_bands=12, fmin=30, fmax=17000, norm_filters=True),
    LogarithmicSpectrogramProcessor(mul=1, add=1)])
  ref = np.asarray(proc(Signal(x, sample_rate=44100, num_channels=1)))
  ours = spectrogram(x)
  assert ref.shape == ours.shape, (ref.shape, ours.shape)
  assert np.max(np.abs(ref - ours)) < 1e-4
