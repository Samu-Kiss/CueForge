"""Art-Net timecode (ArtTimeCode) output, so grandMA3 follows CueForge's transport.

The app in the browser cannot send UDP, so it tells this server where the song is
(POST /timecode) on play, pause, seek and about twice a second while playing. A thread
extrapolates the position on the monotonic clock and sends one ArtTimeCode packet per frame.

grandMA3: Menu > DMX Protocols > Art-Net, Enable Input, a row in Mode Input with the
Timecode Slot the timecode show listens to, on the interface that reaches this computer.
"""

import socket
import sys
import threading
import time

ARTNET_PORT = 6454
# Art-Net "Type" field: 0 Film (24), 1 EBU (25), 2 DF (29.97), 3 SMPTE (30).
FRAME_TYPES = {24: 0, 25: 1, 29.97: 2, 30: 3}
# Stop sending when the app has gone quiet this long while playing (tab closed, crash).
STALE_SECONDS = 3.0
# A position this far from the extrapolated one is a seek, not clock drift.
SEEK_THRESHOLD = 0.5

DF_FRAMES_PER_MINUTE = 30 * 60 - 2
DF_FRAMES_PER_10_MINUTES = DF_FRAMES_PER_MINUTE * 10 + 2


def frame_rate(value) -> float:
  rate = float(value)
  for known in FRAME_TYPES:
    if abs(rate - known) < 0.01:
      return known
  raise ValueError('frame rate must be 24, 25, 29.97 or 30')


def frames_to_smpte(total_frames: int, rate: float):
  """(hours, minutes, seconds, frames) of an absolute frame count, drop-frame for 29.97."""
  nominal = 30 if rate == 29.97 else int(rate)
  label = max(0, int(total_frames))
  if rate == 29.97:
    tens, rem = divmod(label, DF_FRAMES_PER_10_MINUTES)
    dropped = 0 if rem < 2 else 2 * ((rem - 2) // DF_FRAMES_PER_MINUTE)
    label += 18 * tens + dropped
  whole = label // nominal
  return (whole // 3600) % 24, (whole % 3600) // 60, whole % 60, label % nominal


def art_timecode_packet(hours: int, minutes: int, seconds: int, frames: int, rate: float, stream_id: int = 0) -> bytes:
  return bytes([
    *b'Art-Net\x00',
    0x00, 0x97,  # OpTimeCode, little endian
    0, 14,  # protocol version 14
    0, stream_id & 0xFF,  # filler, stream id (Art-Net 4)
    frames, seconds, minutes, hours,
    FRAME_TYPES[rate],
  ])


def _fine_sleep():
  # Windows sleeps in 15.6 ms steps unless asked for 1 ms timers; a frame is 33-42 ms.
  if sys.platform == 'win32':
    try:
      import ctypes
      ctypes.windll.winmm.timeBeginPeriod(1)
    except Exception:
      pass


class TimecodeSender:
  def __init__(self, clock=time.monotonic):
    self._clock = clock
    self._lock = threading.Condition()
    self._socket = None
    self._thread = None
    self.enabled = False
    self.playing = False
    self.rate = 25.0
    self.offset = 0.0  # seconds added to the song position (01:00:00:00 = 3600)
    self.host = '127.0.0.1'
    self.port = ARTNET_PORT
    self.stream_id = 0
    self._anchor_position = 0.0
    self._anchor_time = 0.0
    self._last_update = 0.0
    self._last_frame = None
    self._seq = 0
    self.packets = 0
    self.error = None

  # --- state from the app ---------------------------------------------------------------

  def update(self, data: dict) -> dict:
    with self._lock:
      seq = int(data.get('seq') or 0)
      if seq and seq <= self._seq:
        return self._status_locked()  # a report that arrived after a newer one
      if seq:
        self._seq = seq
      enabled = bool(data.get('enabled', True))
      rate = frame_rate(data.get('fps', self.rate))
      host = str(data.get('host') or self.host).strip()
      port = int(data.get('port') or ARTNET_PORT)
      if not 0 < port < 65536:
        raise ValueError('port out of range')
      position = max(0.0, float(data.get('position', 0.0)))
      playing = bool(data.get('playing')) and enabled
      now = self._clock()
      if (host, port) != (self.host, self.port):
        self.error = None
      self.host, self.port, self.rate = host, port, rate
      self.offset = max(0.0, float(data.get('offset', self.offset)))
      self.stream_id = int(data.get('streamId', self.stream_id)) & 0xFF
      expected = self._position_at(now)
      jumped = not self.playing or abs(position - expected) > SEEK_THRESHOLD
      self.enabled = enabled
      self.playing = playing
      self._anchor_position = position
      self._anchor_time = now
      self._last_update = now
      if jumped:
        self._last_frame = None
      if playing:
        self._ensure_thread()
      self._lock.notify_all()
      return self._status_locked()

  def status(self) -> dict:
    with self._lock:
      return self._status_locked()

  def _status_locked(self) -> dict:
    return {
      'enabled': self.enabled, 'playing': self.playing, 'host': self.host, 'port': self.port,
      'fps': self.rate, 'packets': self.packets, 'error': self.error,
      'timecode': self._label(self._current_frame(self._clock())),
    }

  # --- clock ----------------------------------------------------------------------------

  def _position_at(self, now: float) -> float:
    if not self.playing:
      return self._anchor_position
    return self._anchor_position + max(0.0, now - self._anchor_time)

  def _current_frame(self, now: float) -> int:
    return int((self.offset + self._position_at(now)) * self.rate + 1e-6)

  def _label(self, frame: int) -> str:
    h, m, s, f = frames_to_smpte(frame, self.rate)
    sep = ';' if self.rate == 29.97 else ':'
    return f'{h:02d}:{m:02d}:{s:02d}{sep}{f:02d}'

  # --- sending ---------------------------------------------------------------------------

  def _ensure_thread(self):
    if self._thread and self._thread.is_alive():
      return
    self._thread = threading.Thread(target=self._run, name='artnet-timecode', daemon=True)
    self._thread.start()

  def _open_socket(self):
    if self._socket is None:
      sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
      sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
      self._socket = sock
    return self._socket

  def _run(self):
    _fine_sleep()
    while True:
      with self._lock:
        while not self.playing:
          self._lock.wait()
        now = self._clock()
        if now - self._last_update > STALE_SECONDS:
          self.playing = False
          continue
        frame = self._current_frame(now)
        send = self._last_frame is None or frame > self._last_frame
        if send:
          self._last_frame = frame
          packet = art_timecode_packet(*frames_to_smpte(frame, self.rate), self.rate, self.stream_id)
          target = (self.host, self.port)
        # time until the next frame boundary
        next_at = (frame + 1) / self.rate - self.offset
        wait = max(0.001, min(0.02, next_at - self._position_at(now)))
      if send:
        try:
          self._open_socket().sendto(packet, target)
          with self._lock:
            self.packets += 1
            self.error = None
        except OSError as error:
          with self._lock:
            self.error = str(error)
      time.sleep(wait)
