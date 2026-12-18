import socket
import time

import pytest

from timecode_out import TimecodeSender, art_timecode_packet, frame_rate, frames_to_smpte


def test_packet_layout():
  packet = art_timecode_packet(1, 2, 3, 4, 25)
  assert len(packet) == 19
  assert packet[:8] == b'Art-Net\x00'
  assert packet[8:10] == b'\x00\x97'  # OpTimeCode little endian
  assert packet[10:12] == b'\x00\x0e'
  assert list(packet[14:19]) == [4, 3, 2, 1, 1]  # frames, s, m, h, EBU


def test_frame_types():
  assert [art_timecode_packet(0, 0, 0, 0, r)[18] for r in (24, 25, 29.97, 30)] == [0, 1, 2, 3]
  assert frame_rate('29.97') == 29.97
  with pytest.raises(ValueError):
    frame_rate(60)


def test_smpte_labels():
  assert frames_to_smpte(3600 * 25, 25) == (1, 0, 0, 0)
  assert frames_to_smpte(25 * 61 + 7, 25) == (0, 1, 1, 7)
  # drop-frame skips ;00 and ;01 at minute 1
  assert frames_to_smpte(1800, 29.97) == (0, 1, 0, 2)
  assert frames_to_smpte(17982, 29.97) == (0, 10, 0, 0)


def test_sends_frames_while_playing():
  rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
  rx.bind(('127.0.0.1', 0))
  rx.settimeout(1)
  port = rx.getsockname()[1]
  sender = TimecodeSender()
  status = sender.update({'playing': True, 'position': 10.0, 'fps': 25, 'offset': 3600, 'host': '127.0.0.1', 'port': port})
  assert status['playing'] and status['timecode'].startswith('01:00:10')
  packets = []
  deadline = time.monotonic() + 0.5
  while time.monotonic() < deadline:
    packets.append(rx.recv(64))
  sender.update({'playing': False, 'position': 10.5, 'port': port})
  frames = [(p[17], p[16], p[15], p[14]) for p in packets]
  assert len(packets) >= 10  # ~12 frames in 0.5 s at 25 fps
  assert frames[0][:3] == (1, 0, 10)
  assert frames == sorted(frames) and len(set(frames)) == len(frames)
  rx.close()


def test_pause_holds_position():
  now = [0.0]
  sender = TimecodeSender(clock=lambda: now[0])
  sender.update({'playing': True, 'position': 0, 'fps': 30, 'port': 9})
  assert sender.status()['playing']
  sender.update({'playing': False, 'position': 2})
  assert sender.status()['timecode'] == '00:00:02:00'


def test_late_report_is_ignored():
  sender = TimecodeSender(clock=lambda: 0.0)
  sender.update({'seq': 2, 'playing': False, 'position': 5, 'fps': 25, 'port': 9})
  sender.update({'seq': 1, 'playing': True, 'position': 4, 'fps': 25, 'port': 9})
  assert not sender.status()['playing']
