"""Song structure with All-In-One: sections with functional labels, plus beats and downbeats.

Input is the four htdemucs sources (bass, drums, other, vocals) at 44.1 kHz mono. CueForge sends
the user's own stems when it has them; otherwise demix() separates the full mix with Demucs.
"""

from dataclasses import dataclass
from typing import Dict, List, Optional

import numpy as np
import torch

from .allin1.models import load_pretrained_model
from .allin1.postprocessing import postprocess_functional_structure
from .allin1.postprocessing.helpers import local_maxima
from .spectrogram import SAMPLE_RATE, spectrogram

SOURCES = ('bass', 'drums', 'other', 'vocals')

_models: Dict[str, torch.nn.Module] = {}


def device_name() -> str:
  return 'cuda' if torch.cuda.is_available() else 'cpu'


def get_model(name: str = 'harmonix-all'):
  if name not in _models:
    _models[name] = load_pretrained_model(model_name=name, device=device_name())
  return _models[name]


def demix(mix: np.ndarray, sample_rate: int, on_progress=None) -> Dict[str, np.ndarray]:
  """Separate a stereo or mono mix (channels, samples) into the four sources with htdemucs."""
  from demucs.apply import apply_model
  if 'htdemucs' not in _models:
    from demucs.pretrained import get_model as demucs_model
    _models['htdemucs'] = demucs_model('htdemucs').to(device_name()).eval()
  model = _models['htdemucs']
  wav = torch.from_numpy(np.atleast_2d(mix).astype(np.float32))
  if wav.shape[0] == 1:
    wav = wav.repeat(2, 1)
  if sample_rate != model.samplerate:
    import torchaudio.functional as AF
    wav = AF.resample(wav, sample_rate, model.samplerate)
  ref = wav.mean(0)
  wav = (wav - ref.mean()) / (ref.std() + 1e-8)
  # With one shift and sequential chunks, the next offset is the audio
  # already covered, excluding overlap. Leave the final chunk to finish.
  def chunk(info):
    if info['state'] == 'start':
      position = min(0.99, info['segment_offset'] / wav.shape[-1])
      on_progress((info['model_idx_in_bag'] + position) / info['models'])

  from inspect import signature
  kwargs = {'callback': chunk} if on_progress and 'callback' in signature(apply_model).parameters else {}
  with torch.no_grad():
    sources = apply_model(model, wav[None], device=device_name(), split=True, overlap=0.25, progress=False, **kwargs)[0]
  sources = sources * (ref.std() + 1e-8) + ref.mean()
  out = {name: sources[i].mean(0).cpu().numpy() for i, name in enumerate(model.sources)}
  if model.samplerate != SAMPLE_RATE:
    import torchaudio.functional as AF
    out = {k: AF.resample(torch.from_numpy(v), model.samplerate, SAMPLE_RATE).numpy() for k, v in out.items()}
  return out


def _peaks(activation: torch.Tensor, threshold: float, min_hops: int) -> np.ndarray:
  peaks, _ = local_maxima(activation, filter_size=2 * (min_hops // 2) + 1)
  peaks = peaks.cpu().numpy()
  return np.flatnonzero(peaks > threshold)


@dataclass
class Structure:
  duration: float
  segments: List[dict]
  beats: List[float]
  downbeats: List[float]
  activations: Optional[dict] = None


def analyze_sources(sources: Dict[str, np.ndarray], model_name: str = 'harmonix-all', with_activations: bool = False) -> Structure:
  length = max(len(v) for v in sources.values())
  specs = []
  for name in SOURCES:
    x = sources.get(name)
    if x is None:
      x = np.zeros(length, np.float32)
    x = np.pad(np.asarray(x, np.float32), (0, length - len(x)))
    specs.append(spectrogram(x))
  spec = torch.from_numpy(np.stack(specs))[None].to(device_name())  # 1, K=4, T, F=81
  model = get_model(model_name)
  with torch.no_grad():
    logits = model(spec)
  cfg = model.cfg
  segments = [{'start': float(s.start), 'end': float(s.end), 'label': s.label} for s in postprocess_functional_structure(logits, cfg)]
  beat_act = torch.sigmoid(logits.logits_beat[0])
  downbeat_act = torch.sigmoid(logits.logits_downbeat[0])
  min_hops = int(cfg.min_hops_per_beat)
  beats = (_peaks(beat_act, cfg.best_threshold_beat or cfg.threshold_beat, min_hops) / cfg.fps).tolist()
  downbeats = (_peaks(downbeat_act, cfg.best_threshold_downbeat or cfg.threshold_downbeat, min_hops * 2) / cfg.fps).tolist()
  activations = None
  if with_activations:
    activations = {
      'fps': cfg.fps,
      'beat': beat_act.cpu().numpy().round(4).tolist(),
      'downbeat': downbeat_act.cpu().numpy().round(4).tolist(),
      'section': torch.sigmoid(logits.logits_section[0]).cpu().numpy().round(4).tolist(),
    }
  return Structure(duration=length / SAMPLE_RATE, segments=segments, beats=beats, downbeats=downbeats, activations=activations)
