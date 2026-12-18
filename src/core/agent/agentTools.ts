// The tools an agent can use on the open project (over MCP, see tools/analysis-server/cueforge_bridge.py).
// Each tool reads a snapshot of the app and asks the app for changes through AgentHost, the same
// actions as the UI, so every change shows on the timeline and lands in the cue undo history.

import type { BeatGridPoint, ExportConfiguration, Marker, MarkerCategory, TimecodeFrameRate } from '../../types/cueforge';
import type { TransientCandidate } from '../multiBandAnalysis';
import { compileShow } from '../compiler';
import { validateCompiledShow } from '../validator';
import { clampMarkerTime } from '../timelineNavigation';
import { parseSmpteOffsetToSeconds, formatSecondsToSmpte } from '../timecodeMath';
import { sectionAt, type SongSection } from '../sectionColors';
import { barBeatAt } from '../../components/playback/barBeat';
import type { SongMoment } from '../ml/moments/detectMoments';
import type { DrumHits } from '../ml/moments/sourceEnvelopes';
import toolFile from './agentTools.json';

export const AGENT_TOOLS: { name: string; description: string }[] = toolFile.tools;

/** Enough of an AudioBuffer to measure loudness. */
export interface AgentAudio { sampleRate: number; numberOfChannels: number; getChannelData(channel: number): Float32Array }

export interface AgentTrack {
  id: string;
  name: string;
  type: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  /** Suggestions that came from this track. */
  suggestions: number;
  audio: AgentAudio | null;
}

export interface AgentState {
  project: { id: string; name: string };
  audioFileName: string;
  durationSeconds: number;
  bpm: number;
  timeSignature: { beats: number; unit: number };
  markers: Marker[];
  beatGrid: BeatGridPoint[];
  sections: SongSection[];
  suggestions: TransientCandidate[];
  config: ExportConfiguration;
  playheadSeconds: number;
  isPlaying: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** How many cue changes Ctrl+Z / Ctrl+Y can step through. */
  undoSteps?: number;
  redoSteps?: number;
  /** The full mix as loaded (not the stems' sum). */
  mix: AgentAudio | null;
  tracks: AgentTrack[];
  /** The last analysis shown: musical moments per part and drum hits, when it ran. */
  analysis: { moments?: SongMoment[]; drumHits?: DrumHits } | null;
}

export interface AgentProjectSummary { id: string; name: string; updatedAt: string; cues: number; durationSeconds: number; bpm: number }

/** What the app lets an agent do. Each method acts like the matching UI action. */
export interface AgentHost {
  state(): AgentState;
  setMarkers(update: (prev: Marker[]) => Marker[]): void;
  deleteMarkers(ids: Set<string>): void;
  acceptSuggestions(ids: string[]): void;
  dismissSuggestions(ids: string[]): void;
  renameSection(start: number, label: string): void;
  setBpm(bpm: number): void;
  setTimeSignature(beats: number, unit: number): void;
  setConfig(patch: Partial<ExportConfiguration>, timecodeStart?: string): void;
  setTrack(id: string, patch: { muted?: boolean; solo?: boolean; volume?: number }): void;
  play(from?: number): void;
  pause(): void;
  seek(seconds: number): void;
  stepHistory(redo: boolean): void;
  listProjects(): Promise<AgentProjectSummary[]>;
  openProject(id: string): Promise<void>;
  /** Store a file where a local agent can open it (the local server's agent-files folder); returns its path. */
  saveFile(name: string, data: ArrayBuffer): Promise<string>;
  /** A short note on what the agent did, shown in the app. */
  notify(text: string): void;
}

type Args = Record<string, unknown>;

export class AgentToolError extends Error {}

const CATEGORIES: MarkerCategory[] = ['Structure', 'Hit', 'Effect', 'Note', 'Custom'];
const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

function num(args: Args, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new AgentToolError(`${key} must be a number`);
  return v;
}

function str(args: Args, key: string): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new AgentToolError(`${key} must be a string`);
  return v;
}

function list<T = Args>(args: Args, key: string, required = true): T[] {
  const v = args[key];
  if (v === undefined && !required) return [];
  if (!Array.isArray(v) || (required && v.length === 0)) throw new AgentToolError(`${key} must be a non-empty array`);
  return v as T[];
}

function category(v: unknown): MarkerCategory | undefined {
  if (v === undefined) return undefined;
  if (!CATEGORIES.includes(v as MarkerCategory)) throw new AgentToolError(`category must be one of ${CATEGORIES.join(', ')}`);
  return v as MarkerCategory;
}

/** Seconds of bar/beat on the beat grid (beat may be fractional); past the grid, on the tempo. */
export function timeOfBarBeat(s: AgentState, bar: number, beat = 1): number {
  const whole = Math.floor(beat);
  const grid = s.beatGrid;
  const secondsPerBeat = (60 / s.bpm) * (4 / s.timeSignature.unit);
  const i = grid.findIndex((p) => p.bar === bar && p.beat === whole);
  if (i >= 0) {
    const next = grid[i + 1]?.timestampSeconds ?? grid[i].timestampSeconds + secondsPerBeat;
    return grid[i].timestampSeconds + (beat - whole) * (next - grid[i].timestampSeconds);
  }
  // Off the grid: count beats from its last point (or from 0 without a grid).
  const last = grid[grid.length - 1];
  const beatsPerBar = s.timeSignature.beats;
  const fromIndex = (b: number, bt: number) => (b - 1) * beatsPerBar + (bt - 1);
  const base = last ? last.timestampSeconds : 0;
  const baseIndex = last ? fromIndex(last.bar, last.beat) : 0;
  return base + (fromIndex(bar, beat) - baseIndex) * secondsPerBeat;
}

function resolveTime(s: AgentState, item: Args, required: boolean): number | undefined {
  const time = num(item, 'time');
  const bar = num(item, 'bar');
  if (time !== undefined && bar !== undefined) throw new AgentToolError('give time or bar, not both');
  let t: number | undefined;
  if (time !== undefined) t = time;
  else if (bar !== undefined) t = timeOfBarBeat(s, bar, num(item, 'beat') ?? 1);
  else if (required) throw new AgentToolError('each cue needs a time or a bar');
  if (t === undefined) return undefined;
  if (t < 0 || t > s.durationSeconds + 1e-6) throw new AgentToolError(`time ${round(t)} s is outside the song (0–${round(s.durationSeconds)} s)`);
  return clampMarkerTime(t, s.durationSeconds);
}

function where(s: AgentState, seconds: number) {
  const bb = barBeatAt(s.beatGrid, seconds);
  return {
    time: round(seconds),
    barBeat: bb ? `${bb.bar}.${bb.beat}` : null,
    section: sectionAt(s.sections, seconds)?.label ?? null,
  };
}

function inRange(args: Args) {
  const from = num(args, 'from') ?? -Infinity;
  const to = num(args, 'to') ?? Infinity;
  return (t: number) => t >= from - 1e-6 && t <= to + 1e-6;
}

const sorted = (markers: Marker[]) => [...markers].sort((a, b) => a.timestampSeconds - b.timestampSeconds);

function describeCue(s: AgentState, m: Marker, cueNumber: number | null) {
  return {
    id: m.id,
    cue: cueNumber,
    label: m.label,
    ...where(s, m.timestampSeconds),
    category: m.category,
    fadeIn: m.fadeInSeconds,
    ...(m.fadeOutSeconds !== undefined ? { fadeOut: m.fadeOutSeconds } : {}),
    delay: m.delaySeconds,
    ...(m.comment ? { comment: m.comment } : {}),
    exports: m.confirmed && m.exportEnabled,
    origin: m.origin,
  };
}

/** Cue numbers as the export gives them: exported cues in time order, from 1. */
function cueNumbers(markers: Marker[]) {
  const numbers = new Map<string, number>();
  sorted(markers).filter((m) => m.confirmed && m.exportEnabled).forEach((m, i) => numbers.set(m.id, i + 1));
  return numbers;
}

function describeCues(s: AgentState, markers: Marker[], keep: (m: Marker) => boolean = () => true) {
  const numbers = cueNumbers(markers);
  return sorted(markers).filter(keep).map((m) => describeCue(s, m, numbers.get(m.id) ?? null));
}

function requireIds(s: AgentState, ids: string[], markers = s.markers) {
  const known = new Set(markers.map((m) => m.id));
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) throw new AgentToolError(`No cue with id ${missing.join(', ')} (list_cues gives the ids)`);
}

function nearestGridTime(s: AgentState, t: number, to: 'beat' | 'bar') {
  const points = to === 'bar' ? s.beatGrid.filter((p) => p.beat === 1) : s.beatGrid;
  let best = t, diff = Infinity;
  for (const p of points) {
    const d = Math.abs(p.timestampSeconds - t);
    if (d < diff) { diff = d; best = p.timestampSeconds; }
  }
  return best;
}

/** Loudness of `audio` from a to b seconds in dB (RMS of all channels; -60 is silence). */
export function levelDb(audio: AgentAudio, a: number, b: number): number {
  const start = Math.max(0, Math.floor(a * audio.sampleRate));
  const end = Math.min(audio.getChannelData(0).length, Math.ceil(b * audio.sampleRate));
  if (end <= start) return -60;
  // Up to ~4000 samples per channel and step: plenty for a level, fast on long songs.
  const stride = Math.max(1, Math.floor((end - start) / 4000));
  let sum = 0, n = 0;
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = start; i < end; i += stride) { sum += data[i] * data[i]; n++; }
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  return Math.max(-60, Math.round(20 * Math.log10(rms || 1e-9) * 10) / 10);
}

const MAX_STEPS = 400;

/** One channel (the average of all) for a stretch of samples. */
function monoSlice(audio: AgentAudio, start: number, end: number): Float32Array {
  const out = new Float32Array(Math.max(0, end - start));
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += data[start + i] / audio.numberOfChannels;
  }
  return out;
}

/** One-pole low-pass, in place on a copy. */
function lowPass(x: Float32Array, cutoff: number, rate: number): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  const y = new Float32Array(x.length);
  let v = 0;
  for (let i = 0; i < x.length; i++) { v += a * (x[i] - v); y[i] = v; }
  return y;
}

const db = (sumSquares: number, n: number) => Math.max(-60, Math.round(20 * Math.log10(Math.sqrt(sumSquares / Math.max(1, n)) || 1e-9) * 10) / 10);

/** Low (<200 Hz), mid and high (>3 kHz) levels in dB for each step. */
export function bandLevels(audio: AgentAudio, steps: readonly (readonly [number, number])[]) {
  if (!steps.length) return [];
  const rate = audio.sampleRate;
  const length = audio.getChannelData(0).length;
  const first = Math.max(0, Math.floor(steps[0][0] * rate));
  const last = Math.min(length, Math.ceil(steps[steps.length - 1][1] * rate));
  const x = monoSlice(audio, first, last);
  const low = lowPass(x, 200, rate);
  const belowHigh = lowPass(x, 3000, rate);
  return steps.map(([a, b]) => {
    const i0 = Math.max(0, Math.floor(a * rate) - first), i1 = Math.min(x.length, Math.ceil(b * rate) - first);
    let l = 0, m = 0, h = 0;
    for (let i = i0; i < i1; i++) {
      const lo = low[i], mid = belowHigh[i] - low[i], hi = x[i] - belowHigh[i];
      l += lo * lo; m += mid * mid; h += hi * hi;
    }
    const n = i1 - i0;
    return { low: db(l, n), mid: db(m, n), high: db(h, n) };
  });
}

/** 16-bit PCM WAV of `channels` at `rate`. */
export function encodeWav(channels: Float32Array[], rate: number): ArrayBuffer {
  const frames = channels[0]?.length ?? 0;
  const count = channels.length;
  const buffer = new ArrayBuffer(44 + frames * count * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * count * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, count, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * count * 2, true); view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, frames * count * 2, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

/** Linear resampling (enough for analysis; the original rate is kept when not asked). */
function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const out = new Float32Array(Math.floor((x.length * to) / from));
  const ratio = from / to;
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio, j = Math.floor(p), f = p - j;
    out[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? x[j] ?? 0) * f;
  }
  return out;
}

const fileSafe = (name: string) => name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[^A-Za-z0-9 _-]+/g, '_').trim().slice(0, 60) || 'track';

/** Step boundaries over [from, to]: bar or beat starts on the grid, else whole seconds. */
function activitySteps(s: AgentState, from: number, to: number, per: string) {
  const points = per === 'second' || !s.beatGrid.length ? []
    : (per === 'beat' ? s.beatGrid : s.beatGrid.filter((p) => p.beat === 1)).map((p) => p.timestampSeconds);
  let edges: number[];
  if (points.length) {
    edges = [...points.filter((t) => t > from + 1e-6 && t < to - 1e-6)];
    const before = points.filter((t) => t <= from + 1e-6).pop();
    edges.unshift(before ?? from);
    edges.push(to);
  } else {
    edges = [];
    for (let t = Math.floor(from); t < to; t++) edges.push(Math.max(t, from));
    edges.push(to);
  }
  return edges.slice(0, -1).map((a, i) => [a, edges[i + 1]] as const);
}

/** Tracks with audio named by `args.tracks` (default: all, the mix first). */
function pickTracks(s: AgentState, args: Args) {
  const all = [
    ...(s.mix ? [{ id: 'mix', name: s.audioFileName, audio: s.mix }] : []),
    ...s.tracks.filter((t) => t.audio).map((t) => ({ id: t.id, name: t.name, audio: t.audio! })),
  ];
  const wanted = list<string>(args, 'tracks', false).map(String);
  const unknown = wanted.filter((id) => !all.some((t) => t.id === id));
  if (unknown.length) throw new AgentToolError(`No track with audio and id ${unknown.join(', ')} (list_tracks gives the ids)`);
  const tracks = wanted.length ? all.filter((t) => wanted.includes(t.id)) : all;
  if (!tracks.length) throw new AgentToolError('This project has no audio loaded.');
  return tracks;
}

let manualIds = 0;
const newCueId = () => `m-agent-${Date.now()}-${(manualIds++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** Run one tool. Returns what goes back to the agent (JSON); throws AgentToolError for bad input. */
export async function runAgentTool(host: AgentHost, tool: string, args: Args = {}): Promise<unknown> {
  const s = host.state();
  switch (tool) {
    case 'get_project': {
      const numbers = cueNumbers(s.markers);
      return {
        project: s.project,
        audio: s.audioFileName,
        durationSeconds: round(s.durationSeconds),
        bpm: round(s.bpm, 2),
        timeSignature: `${s.timeSignature.beats}/${s.timeSignature.unit}`,
        bars: s.beatGrid.length ? s.beatGrid[s.beatGrid.length - 1].bar : null,
        sections: s.sections.map((x) => ({ label: x.label, start: round(x.start), end: round(x.end) })),
        cues: s.markers.length,
        exportedCues: numbers.size,
        suggestionsToReview: s.suggestions.length,
        playhead: { ...where(s, s.playheadSeconds), playing: s.isPlaying },
        export: exportSettings(s.config),
        canUndo: s.canUndo,
        canRedo: s.canRedo,
      };
    }

    case 'list_cues':
      return { cues: describeCues(s, s.markers, (m) => inRange(args)(m.timestampSeconds)) };

    case 'list_sections':
      return {
        sections: s.sections.map((x) => {
          const a = barBeatAt(s.beatGrid, x.start), b = barBeatAt(s.beatGrid, Math.max(x.start, x.end - 1e-3));
          return { label: x.label, start: round(x.start), end: round(x.end), bars: a && b ? `${a.bar}–${b.bar}` : null };
        }),
      };

    case 'list_suggestions': {
      const keep = inRange(args);
      return {
        suggestions: [...s.suggestions].sort((a, b) => a.timestampSeconds - b.timestampSeconds)
          .filter((c) => keep(c.timestampSeconds))
          .map((c) => ({
            id: c.id,
            label: c.suggestedLabel,
            ...where(s, c.timestampSeconds),
            category: c.suggestedCategory,
            kind: c.sectionKind ?? c.eventKind ?? null,
            source: c.sourceStemName ?? null,
            ...(c.explanation ? { why: c.explanation } : {}),
          })),
      };
    }

    case 'list_tracks':
      return {
        tracks: [
          ...(s.mix ? [{ id: 'mix', name: s.audioFileName, type: 'mix', seconds: round(s.mix.getChannelData(0).length / s.mix.sampleRate, 2) }] : []),
          ...s.tracks.map((t) => ({
            id: t.id, name: t.name, type: t.type, muted: t.muted, solo: t.solo, volume: round(t.volume, 2),
            suggestions: t.suggestions, hasAudio: !!t.audio,
          })),
        ],
        ...(s.tracks.length ? {} : { note: 'No stems in this project: only the mix. Stems (drums, bass, vocals...) give much better analysis and activity.' }),
      };

    case 'export_track_audio': {
      const tracks = pickTracks(s, args);
      const from = Math.max(0, num(args, 'from') ?? 0);
      const to = Math.min(s.durationSeconds, num(args, 'to') ?? s.durationSeconds);
      if (to <= from) throw new AgentToolError('to must be after from');
      const rate = num(args, 'sampleRate');
      const range = from > 0 || to < s.durationSeconds ? `_${from.toFixed(1)}-${to.toFixed(1)}s` : '';
      const files = [];
      for (const t of tracks) {
        const own = t.audio.sampleRate;
        const start = Math.floor(from * own), end = Math.min(t.audio.getChannelData(0).length, Math.ceil(to * own));
        let channels = args.mono === true ? [monoSlice(t.audio, start, end)]
          : Array.from({ length: Math.min(2, t.audio.numberOfChannels) }, (_, c) => t.audio.getChannelData(c).slice(start, end));
        const outRate = rate ?? own;
        channels = channels.map((c) => resample(c, own, outRate));
        const wav = encodeWav(channels, outRate);
        const path = await host.saveFile(`${fileSafe(s.project.name)}_${fileSafe(t.name)}${range}.wav`, wav);
        files.push({ track: t.id, name: t.name, path, from: round(from), seconds: round(channels[0].length / outRate), sampleRate: outRate, channels: channels.length, bytes: wav.byteLength });
      }
      host.notify(`Agent exported ${plural(files.length, 'track')}`);
      return { files, note: 'Times in each file start at `from` of the song.' };
    }

    case 'get_track_activity': {
      const tracks = pickTracks(s, args);
      const from = Math.max(0, num(args, 'from') ?? 0);
      const to = Math.min(s.durationSeconds, num(args, 'to') ?? s.durationSeconds);
      if (to <= from) throw new AgentToolError('to must be after from');
      const per = (str(args, 'per') ?? 'bar') as 'bar' | 'beat' | 'second';
      const steps = activitySteps(s, from, to, per);
      if (steps.length > MAX_STEPS) {
        throw new AgentToolError(`${steps.length} ${per}s in that range: at most ${MAX_STEPS} per call. Narrow from/to or use a bigger step.`);
      }
      return {
        per: s.beatGrid.length ? per : 'second',
        unit: 'dB RMS (-60 = silent)',
        steps: steps.map(([a]) => ({ ...where(s, a) })),
        tracks: tracks.map((t) => ({
          id: t.id, name: t.name, levels: steps.map(([a, b]) => levelDb(t.audio, a, b)),
          ...(args.bands === true ? { bands: bandLevels(t.audio, steps) } : {}),
        })),
      };
    }

    case 'list_moments': {
      const moments = s.analysis?.moments;
      if (!moments) throw new AgentToolError('No musical moments in memory: the analysis results are not saved with the project, only its suggestions (list_suggestions). Run Analyze again in the app to get them.');
      const keep = inRange(args);
      const min = num(args, 'minStrength') ?? 0;
      return {
        moments: moments.filter((m) => keep(m.time) && m.strength >= min)
          .sort((a, b) => a.time - b.time)
          .map((m) => ({
            ...where(s, m.time), ...(m.end !== undefined ? { end: round(m.end) } : {}),
            kind: m.kind, part: m.sourceName ?? m.source, label: m.label, strength: round(m.strength, 2), why: m.reason,
          })),
      };
    }

    case 'list_drum_hits': {
      const hits = s.analysis?.drumHits;
      if (!hits) throw new AgentToolError('No drum hits in memory: they come from the local server\'s drum transcription (ADTOF) during Analyze and are not saved with the project. Run Analyze again with the local server running; if it still fails, ADTOF is not installed.');
      const keep = inRange(args);
      const pieces = list<string>(args, 'pieces', false);
      const out: Record<string, { time: number; barBeat: string | null }[]> = {};
      for (const [piece, times] of Object.entries(hits)) {
        if (pieces.length && !pieces.includes(piece)) continue;
        out[piece] = (times ?? []).filter(keep).map((t) => ({ time: round(t), barBeat: where(s, t).barBeat }));
      }
      const total = Object.values(out).reduce((n, v) => n + v.length, 0);
      if (total > 2000) throw new AgentToolError(`${total} hits in that range: narrow from/to or pick pieces.`);
      return { hits: out };
    }

    case 'set_track': {
      const id = str(args, 'id');
      const track = s.tracks.find((t) => t.id === id);
      if (!track) throw new AgentToolError(`No stem with id ${id} (list_tracks gives the ids; the mix has no mute or solo)`);
      const patch: { muted?: boolean; solo?: boolean; volume?: number } = {};
      for (const key of ['muted', 'solo'] as const) {
        if (args[key] !== undefined) {
          if (typeof args[key] !== 'boolean') throw new AgentToolError(`${key} must be true or false`);
          patch[key] = args[key] as boolean;
        }
      }
      const volume = num(args, 'volume');
      if (volume !== undefined) patch.volume = Math.max(0, Math.min(1, volume));
      if (!Object.keys(patch).length) throw new AgentToolError('give muted, solo or volume');
      host.setTrack(track.id, patch);
      return { track: { id: track.id, name: track.name, muted: track.muted, solo: track.solo, volume: track.volume, ...patch } };
    }

    case 'add_cues': {
      const items = list(args, 'cues');
      const created: Marker[] = items.map((item) => {
        const label = str(item, 'label')?.trim();
        if (!label) throw new AgentToolError('each cue needs a label');
        const comment = str(item, 'comment');
        return {
          id: newCueId(),
          label,
          timestampSeconds: resolveTime(s, item, true)!,
          category: category(item.category) ?? 'Hit',
          origin: 'manual',
          confirmed: true,
          exportEnabled: true,
          fadeInSeconds: Math.max(0, num(item, 'fadeIn') ?? 0),
          delaySeconds: Math.max(0, num(item, 'delay') ?? 0),
          ...(comment ? { comment } : {}),
          notes: 'Added by an agent.',
        };
      });
      host.setMarkers((prev) => [...prev, ...created]);
      host.notify(`Agent added ${plural(created.length, 'cue')}`);
      const after = [...s.markers, ...created];
      const numbers = cueNumbers(after);
      return { added: created.map((m) => describeCue(s, m, numbers.get(m.id) ?? null)) };
    }

    case 'update_cues': {
      const updates = list(args, 'updates');
      requireIds(s, updates.map((u) => String(u.id)));
      const patches = new Map<string, Partial<Marker>>();
      for (const u of updates) {
        const patch: Partial<Marker> = {};
        const label = str(u, 'label');
        if (label !== undefined) { if (!label.trim()) throw new AgentToolError('label cannot be empty'); patch.label = label.trim(); }
        const t = resolveTime(s, u, false);
        if (t !== undefined) patch.timestampSeconds = t;
        const c = category(u.category);
        if (c) patch.category = c;
        const fadeIn = num(u, 'fadeIn'); if (fadeIn !== undefined) patch.fadeInSeconds = Math.max(0, fadeIn);
        const fadeOut = num(u, 'fadeOut'); if (fadeOut !== undefined) patch.fadeOutSeconds = Math.max(0, fadeOut);
        const delay = num(u, 'delay'); if (delay !== undefined) patch.delaySeconds = Math.max(0, delay);
        const comment = str(u, 'comment'); if (comment !== undefined) patch.comment = comment || undefined;
        if (u.exportEnabled !== undefined) {
          if (typeof u.exportEnabled !== 'boolean') throw new AgentToolError('exportEnabled must be true or false');
          patch.exportEnabled = u.exportEnabled;
        }
        patches.set(String(u.id), { ...patches.get(String(u.id)), ...patch });
      }
      const apply = (list: Marker[]) => list.map((m) => (patches.has(m.id) ? { ...m, ...patches.get(m.id) } : m));
      host.setMarkers(apply);
      host.notify(`Agent changed ${plural(patches.size, 'cue')}`);
      return { updated: describeCues(s, apply(s.markers), (m) => patches.has(m.id)) };
    }

    case 'delete_cues': {
      const ids = list<string>(args, 'ids').map(String);
      requireIds(s, ids);
      host.deleteMarkers(new Set(ids));
      host.notify(`Agent deleted ${plural(ids.length, 'cue')}`);
      return { deleted: ids.length, remaining: s.markers.length - new Set(ids).size };
    }

    case 'shift_cues': {
      const ids = new Set(list<string>(args, 'ids').map(String));
      requireIds(s, [...ids]);
      const seconds = num(args, 'seconds');
      const beats = num(args, 'beats');
      if ((seconds === undefined) === (beats === undefined)) throw new AgentToolError('give seconds or beats');
      const delta = seconds ?? beats! * (60 / s.bpm) * (4 / s.timeSignature.unit);
      const apply = (list: Marker[]) => list.map((m) => (ids.has(m.id)
        ? { ...m, timestampSeconds: clampMarkerTime(m.timestampSeconds + delta, s.durationSeconds) } : m));
      host.setMarkers(apply);
      host.notify(`Agent moved ${plural(ids.size, 'cue')}`);
      return { moved: describeCues(s, apply(s.markers), (m) => ids.has(m.id)) };
    }

    case 'snap_cues': {
      if (!s.beatGrid.length) throw new AgentToolError('This song has no beat grid yet: analyze it or set the tempo first.');
      const to = args.to === 'bar' ? 'bar' : 'beat';
      const given = list<string>(args, 'ids', false).map(String);
      if (given.length) requireIds(s, given);
      const ids = new Set(given.length ? given : s.markers.map((m) => m.id));
      const apply = (list: Marker[]) => list.map((m) => (ids.has(m.id)
        ? { ...m, timestampSeconds: clampMarkerTime(nearestGridTime(s, m.timestampSeconds, to), s.durationSeconds) } : m));
      const after = apply(s.markers);
      const changed = new Set(after.filter((m, i) => m.timestampSeconds !== s.markers[i].timestampSeconds).map((m) => m.id));
      if (changed.size) {
        host.setMarkers(apply);
        host.notify(`Agent snapped ${plural(changed.size, 'cue')} to the ${to}`);
      }
      return { snapped: describeCues(s, after, (m) => changed.has(m.id)), alreadyOnGrid: ids.size - changed.size };
    }

    case 'accept_suggestions':
    case 'dismiss_suggestions': {
      const ids = list<string>(args, 'ids').map(String);
      const known = new Set(s.suggestions.map((c) => c.id));
      const missing = ids.filter((id) => !known.has(id));
      if (missing.length) throw new AgentToolError(`No suggestion with id ${missing.join(', ')} (list_suggestions gives the ids)`);
      if (tool === 'accept_suggestions') {
        host.acceptSuggestions(ids);
        host.notify(`Agent accepted ${plural(ids.length, 'suggestion')}`);
        return { accepted: ids.length, suggestionsLeft: s.suggestions.length - ids.length };
      }
      host.dismissSuggestions(ids);
      host.notify(`Agent dismissed ${plural(ids.length, 'suggestion')}`);
      return { dismissed: ids.length, suggestionsLeft: s.suggestions.length - ids.length };
    }

    case 'rename_section': {
      const start = num(args, 'start');
      const label = str(args, 'label')?.trim();
      if (start === undefined || !label) throw new AgentToolError('give the section start and a label');
      const section = s.sections.find((x) => Math.abs(x.start - start) < 0.05);
      if (!section) throw new AgentToolError(`No section starts at ${start} s (list_sections gives the starts)`);
      host.renameSection(section.start, label);
      host.notify(`Agent renamed ${section.label} to ${label}`);
      return { renamed: { from: section.label, to: label, start: round(section.start) } };
    }

    case 'set_tempo': {
      const bpm = num(args, 'bpm');
      const beats = num(args, 'beatsPerBar');
      const unit = num(args, 'beatUnit');
      if (bpm === undefined && beats === undefined && unit === undefined) throw new AgentToolError('give bpm, beatsPerBar or beatUnit');
      if (bpm !== undefined && (bpm < 30 || bpm > 300)) throw new AgentToolError('bpm must be between 30 and 300');
      if (bpm !== undefined) host.setBpm(bpm);
      if (beats !== undefined || unit !== undefined) host.setTimeSignature(beats ?? s.timeSignature.beats, unit ?? s.timeSignature.unit);
      host.notify('Agent changed the tempo');
      return {
        bpm: bpm ?? s.bpm,
        timeSignature: `${beats ?? s.timeSignature.beats}/${unit ?? s.timeSignature.unit}`,
        note: 'The beat grid was rebuilt from this tempo; analyze again for new suggestions.',
      };
    }

    case 'set_export_settings': {
      const patch: Partial<ExportConfiguration> = {};
      for (const key of ['songTitle', 'sequenceName', 'timecodeName'] as const) {
        const v = str(args, key); if (v !== undefined) patch[key] = v;
      }
      for (const key of ['sequenceId', 'timecodeId', 'macroId'] as const) {
        const v = num(args, key);
        if (v !== undefined) { if (!Number.isInteger(v) || v < 1) throw new AgentToolError(`${key} must be a whole number from 1`); patch[key] = v; }
      }
      const fps = num(args, 'frameRate');
      if (fps !== undefined) { if (![24, 25, 29.97, 30].includes(fps)) throw new AgentToolError('frameRate must be 24, 25, 29.97 or 30'); patch.frameRate = fps as TimecodeFrameRate; }
      const latency = num(args, 'latencyMs'); if (latency !== undefined) patch.latencyCompensationMs = latency;
      const mode = str(args, 'executionMode');
      if (mode !== undefined) { if (mode !== 'Go+' && mode !== 'Goto(Status)') throw new AgentToolError('executionMode must be Goto(Status) or Go+'); patch.executionMode = mode; }
      if (args.uppercaseCueNames !== undefined) {
        if (typeof args.uppercaseCueNames !== 'boolean') throw new AgentToolError('uppercaseCueNames must be true or false');
        patch.uppercaseCueNames = args.uppercaseCueNames;
      }
      const start = str(args, 'timecodeStart');
      if (start !== undefined) {
        if (!/^\d{1,2}[:;.]\d{2}[:;.]\d{2}[:;.]\d{2}$/.test(start.trim())) throw new AgentToolError('timecodeStart must be HH:MM:SS:FF');
        patch.timecodeOffsetSeconds = parseSmpteOffsetToSeconds(start, patch.frameRate ?? s.config.frameRate);
      }
      if (!Object.keys(patch).length) throw new AgentToolError('nothing to change');
      host.setConfig(patch, start);
      host.notify('Agent changed the export settings');
      return { export: exportSettings({ ...s.config, ...patch }) };
    }

    case 'validate_export': {
      const report = validateCompiledShow(compileShow(s.markers, s.config));
      return {
        valid: report.isValid,
        errors: report.errors,
        warnings: report.warnings,
        checks: report.checks.filter((c) => !c.passed).map((c) => ({ check: c.title, severity: c.severity, details: c.details })),
        exportedCues: cueNumbers(s.markers).size,
      };
    }

    case 'playback': {
      const action = str(args, 'action');
      const time = num(args, 'time');
      if (time !== undefined && (time < 0 || time > s.durationSeconds)) throw new AgentToolError(`time must be within 0–${round(s.durationSeconds)} s`);
      if (action === 'seek') {
        if (time === undefined) throw new AgentToolError('seek needs a time');
        host.seek(time);
      } else if (action === 'play') host.play(time);
      else if (action === 'pause') host.pause();
      else throw new AgentToolError('action must be play, pause or seek');
      return { action, ...where(s, time ?? s.playheadSeconds) };
    }

    case 'undo_cues': {
      const redo = args.redo === true;
      const asked = Math.max(1, Math.min(50, Math.floor(num(args, 'steps') ?? 1)));
      if (redo ? !s.canRedo : !s.canUndo) throw new AgentToolError(redo ? 'Nothing to redo.' : 'Nothing to undo.');
      const available = (redo ? s.redoSteps : s.undoSteps) ?? asked;
      const steps = Math.min(asked, available);
      for (let i = 0; i < steps; i++) host.stepHistory(redo);
      host.notify(redo ? 'Agent redid cue changes' : 'Agent undid cue changes');
      return {
        [redo ? 'redone' : 'undone']: steps,
        [redo ? 'redoLeft' : 'undoLeft']: available - steps,
        note: 'One step per change that moved, added, edited or deleted cues (a tool that changed nothing adds no step). The history is shared with the user\'s own edits.',
      };
    }

    case 'list_projects':
      return { current: s.project, projects: await host.listProjects() };

    case 'open_project': {
      const id = str(args, 'id');
      if (!id) throw new AgentToolError('give a project id (list_projects gives them)');
      const projects = await host.listProjects();
      const target = projects.find((p) => p.id === id);
      if (!target) throw new AgentToolError(`No project with id ${id}`);
      await host.openProject(id);
      return { opened: { id: target.id, name: target.name } };
    }

    default:
      throw new AgentToolError(`Unknown tool ${tool}`);
  }
}

function exportSettings(c: ExportConfiguration) {
  return {
    songTitle: c.songTitle,
    sequenceId: c.sequenceId,
    sequenceName: c.sequenceName,
    timecodeId: c.timecodeId,
    timecodeName: c.timecodeName,
    macroId: c.macroId,
    frameRate: c.frameRate,
    timecodeStart: formatSecondsToSmpte(c.timecodeOffsetSeconds, c.frameRate),
    latencyMs: c.latencyCompensationMs,
    executionMode: c.executionMode,
    uppercaseCueNames: c.uppercaseCueNames ?? false,
  };
}
