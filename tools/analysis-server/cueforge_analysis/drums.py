"""Drum transcription with ADTOF (Zehren, Alunno, Bientinesi), through the PyTorch port
github.com/xavriley/ADTOF-pytorch. Optional: the weights are CC BY-NC-SA 4.0 (non-commercial),
so they are not part of CueForge; setup installs the package separately (see README).

transcribe(drums, rate) -> {'kick': [s, ...], 'snare': [...], 'tom': [...], 'hihat': [...], 'cymbal': [...]}
or None when ADTOF is not installed.
"""

from typing import Dict, List, Optional

import numpy as np

ADTOF_RATE = 44100
FPS = 100
# ADTOF's five classes, as General MIDI drum notes.
CLASSES = {35: 'kick', 38: 'snare', 47: 'tom', 42: 'hihat', 49: 'cymbal'}

_model = None
_processor = None
_unavailable = False


def available() -> bool:
  global _unavailable
  if _unavailable:
    return False
  try:
    import adtof_pytorch  # noqa: F401
    return True
  except Exception:
    _unavailable = True
    return False


def _load(device: str):
  global _model, _processor
  if _model is None:
    import torch
    from adtof_pytorch import calculate_n_bins, create_frame_rnn_model, get_default_weights_path, load_pytorch_weights
    from adtof_pytorch.audio import create_adtof_processor
    model = create_frame_rnn_model(calculate_n_bins())
    weights = get_default_weights_path()
    if not weights:
      raise RuntimeError('ADTOF weights not found')
    model = load_pytorch_weights(model, weights, strict=False)
    model.eval()
    _model = model.to(device)
    _processor = create_adtof_processor(sample_rate=ADTOF_RATE, fps=FPS)
  return _model, _processor


def transcribe(drums: np.ndarray, rate: int, device: str = 'cpu') -> Optional[Dict[str, List[float]]]:
  """Onset times (s) of each drum class in a drum stem (or a mix)."""
  if not available():
    return None
  import torch
  from adtof_pytorch import LABELS_5, PeakPicker
  if rate != ADTOF_RATE:
    from math import gcd
    from scipy.signal import resample_poly
    g = gcd(rate, ADTOF_RATE)
    drums = resample_poly(drums, ADTOF_RATE // g, rate // g).astype(np.float32)
  model, processor = _load(device)
  spec = processor.apply_filterbank(processor.compute_stft(np.ascontiguousarray(drums, dtype=np.float32)))
  x = torch.from_numpy(spec.T[:, :, np.newaxis].astype(np.float32)).unsqueeze(0).to(device)
  with torch.no_grad():
    pred = model(x).cpu().numpy()
  peaks = PeakPicker(fps=FPS).pick(pred, labels=LABELS_5, label_offset=0)[0]
  return {CLASSES[int(label)]: [round(float(t), 4) for t in times] for label, times in peaks.items()}
