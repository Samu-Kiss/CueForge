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
import toolFile from './agentTools.json';

export const AGENT_TOOLS: { name: string; description: string }[] = toolFile.tools;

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
  play(from?: number): void;
  pause(): void;
  seek(seconds: number): void;
  stepHistory(redo: boolean): void;
  listProjects(): Promise<AgentProjectSummary[]>;
  openProject(id: string): Promise<void>;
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
      const steps = Math.max(1, Math.min(50, Math.floor(num(args, 'steps') ?? 1)));
      if (redo ? !s.canRedo : !s.canUndo) throw new AgentToolError(redo ? 'Nothing to redo.' : 'Nothing to undo.');
      for (let i = 0; i < steps; i++) host.stepHistory(redo);
      host.notify(redo ? 'Agent redid cue changes' : 'Agent undid cue changes');
      return { [redo ? 'redone' : 'undone']: steps, note: 'Stops early when the history runs out; list_cues shows the result.' };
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
  };
}
