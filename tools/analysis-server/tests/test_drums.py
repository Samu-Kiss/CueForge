import numpy as np


def test_without_adtof_the_server_goes_on(monkeypatch):
  import builtins
  from cueforge_analysis import drums
  real_import = builtins.__import__

  def no_adtof(name, *args, **kwargs):
    if name.startswith('adtof_pytorch'):
      raise ImportError(name)
    return real_import(name, *args, **kwargs)

  monkeypatch.setattr(builtins, '__import__', no_adtof)
  monkeypatch.setattr(drums, '_unavailable', False)
  assert drums.available() is False
  assert drums.transcribe(np.zeros(44100, np.float32), 44100) is None


def test_classes_are_adtof_general_midi_notes():
  from cueforge_analysis.drums import CLASSES
  assert CLASSES == {35: 'kick', 38: 'snare', 47: 'tom', 42: 'hihat', 49: 'cymbal'}
