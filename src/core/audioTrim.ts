// Cutting the song to a range: the audio, and everything placed on its timeline, move with the cut.
import type { BeatGridPoint, Marker } from '../types/cueforge';
import type { TransientCandidate } from './multiBandAnalysis';

export interface TrimRange { start: number; end: number }

/** The samples of each channel between `start` and `end` seconds. */
export function sliceChannels(channels: Float32Array[], sampleRate: number, { start, end }: TrimRange): Float32Array[] {
  const length = channels[0]?.length ?? 0;
  const a = Math.max(0, Math.min(length, Math.round(start * sampleRate)));
  const b = Math.max(a, Math.min(length, Math.round(end * sampleRate)));
  return channels.map((c) => c.slice(a, b));
}

/** A new AudioBuffer holding `range` of `buffer`. */
export function sliceAudioBuffer(buffer: AudioBuffer, range: TrimRange): AudioBuffer {
  const channels = sliceChannels(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate, range);
  const out = new AudioBuffer({ length: Math.max(1, channels[0].length), numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  channels.forEach((c, i) => out.copyToChannel(c, i));
  return out;
}

/** 16-bit PCM WAV with every channel (the saved project keeps the song in stereo). */
export function wavFromChannels(channels: Float32Array[], sampleRate: number): Blob {
  const n = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytes = new ArrayBuffer(44 + frames * n * 2);
  const view = new DataView(bytes);
  const text = (offset: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * n * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, n, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * n * 2, true); view.setUint16(32, n * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, frames * n * 2, true);
  let o = 44;
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < n; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][f]));
      view.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

const inside = (t: number, { start, end }: TrimRange) => t >= start - 1e-6 && t <= end + 1e-6;
const shift = (t: number, range: TrimRange) => Number(Math.max(0, t - range.start).toFixed(3));

/** Cues inside the range, moved with the cut; the ones cut away are dropped. */
export function trimMarkers(markers: Marker[], range: TrimRange): Marker[] {
  return markers.filter((m) => inside(m.timestampSeconds, range)).map((m) => ({ ...m, timestampSeconds: shift(m.timestampSeconds, range) }));
}

export function trimCandidates(candidates: TransientCandidate[], range: TrimRange): TransientCandidate[] {
  return candidates.filter((c) => inside(c.timestampSeconds, range)).map((c) => ({ ...c, timestampSeconds: shift(c.timestampSeconds, range) }));
}

/** The beat grid inside the range; bars are counted again from the first bar that is left. */
export function trimBeatGrid(grid: BeatGridPoint[], range: TrimRange): BeatGridPoint[] {
  const kept = grid.filter((p) => inside(p.timestampSeconds, range));
  const firstBar = kept.find((p) => p.beat === 1)?.bar ?? kept[0]?.bar ?? 1;
  return kept.map((p) => ({ ...p, timestampSeconds: shift(p.timestampSeconds, range), bar: p.bar - firstBar + 1 }));
}

/** Sections cut to the range (a section the cut goes through keeps the part that is left). */
export function trimSections<S extends { start: number; end: number }>(sections: S[], range: TrimRange): S[] {
  return sections
    .filter((s) => s.end > range.start + 0.05 && s.start < range.end - 0.05)
    .map((s) => ({ ...s, start: shift(Math.max(s.start, range.start), range), end: shift(Math.min(s.end, range.end), range) }));
}
