import { detailedMoments } from './detail';
import { cueMoments } from './cueMoments';
// Main-thread side of the ML song analysis: resampling, the worker, and conversion of the
// result into the app's beat grid and review-shelf candidates.

import { BeatGridPoint } from '../../types/cueforge';
import { TransientCandidate } from '../multiBandAnalysis';
import { BEAT_THIS_SR } from './beatThisFrontend';
import type { AnalysisProgress, PartialSongAnalysis, SongAnalysis } from './musicAnalysis';
import { LOCAL_ANALYSIS_URL, localServerEnabled, probeLocalServer } from './localAnalysisServer';
import type { WorkerRequest, WorkerResponse } from './musicAnalysis.worker';
import type { SongEvent, SongSection } from './songStructure';
import type { SongMoment } from './moments/detectMoments';

export type { PartialSongAnalysis, SongAnalysis } from './musicAnalysis';
export type { SongSection } from './songStructure';
export { MODEL_ATTRIBUTION, withSensitivity } from './musicAnalysis';
export { LOCAL_ANALYSIS_URL, probeLocalServer } from './localAnalysisServer';
export { mixStems, refineWithStems, type StemInput } from './stemFusion';

export type MusicAnalysisStatus =
  | { phase: 'preparing' }
  | { phase: 'connecting' }
  | { phase: 'downloading'; loaded: number; total: number }
  | { phase: 'loading-models' }
  | (AnalysisProgress & { phase: 'analyzing'; backend?: string; server?: string });

/** Thrown when a newer analysis replaced this one; callers can ignore it. */
export class AnalysisSuperseded extends Error {}

/** No message from the worker for this long means something is stuck. */
const WATCHDOG_MS = 120_000;
/** WebGPU must finish its first beat chunk within this long, or the run restarts on WebAssembly. */
const GPU_STALL_MS = 30_000;
const NO_WEBGPU_KEY = 'cueforge.analysis.noWebGpu';
const log = (...args: unknown[]) => console.info('[CueForge analysis]', ...args);

/** Firefox's WebGPU hangs with these models, and a stall elsewhere is remembered for next time. */
function webGpuAllowed(): boolean {
  if (typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent)) return false;
  try {
    return localStorage.getItem(NO_WEBGPU_KEY) !== '1';
  } catch {
    return true;
  }
}

function rememberNoWebGpu() {
  try {
    localStorage.setItem(NO_WEBGPU_KEY, '1');
  } catch {
    // Private mode: retry WebGPU next time.
  }
}

/** Mono 22050 Hz copy of the buffer. OfflineAudioContext downmixes stereo as (L + R) / 2, like beat_this. */
export async function resampleForAnalysis(buffer: AudioBuffer, sampleRate = BEAT_THIS_SR): Promise<Float32Array> {
  const frames = Math.max(1, Math.ceil(buffer.duration * sampleRate));
  const context = new OfflineAudioContext(1, frames, sampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  const rendered = await context.startRendering();
  return rendered.getChannelData(0).slice();
}

let worker: Worker | null = null;
let cancelCurrent: (() => void) | null = null;

/** Stop the running analysis. The models stay cached, so the next run only reloads them from disk. */
export function cancelSongAnalysis() {
  cancelCurrent?.();
  cancelCurrent = null;
}
let nextId = 1;

function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('./musicAnalysis.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Analyse a decoded song. Models download on first use (about 190 MB) and are cached by the browser. */
export async function analyzeSongWithModels(
  buffer: AudioBuffer,
  options: { sensitivity?: number; onStatus?: (status: MusicAnalysisStatus) => void; onPartial?: (partial: PartialSongAnalysis) => void } = {},
): Promise<SongAnalysis & { backend: string }> {
  const started = performance.now();
  const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;
  let serverDevice: string | undefined;
  const status = (next: MusicAnalysisStatus) => options.onStatus?.(next.phase === 'analyzing' && next.stage === 'sections' && next.localPhase !== 'fallback' && serverDevice ? { ...next, server: serverDevice } : next);
  status({ phase: 'preparing' });
  log(`start: ${buffer.duration.toFixed(1)} s of audio, ${buffer.numberOfChannels} ch @ ${buffer.sampleRate} Hz`);
  const [wave, server] = await Promise.all([resampleForAnalysis(buffer), localServerEnabled() ? probeLocalServer() : Promise.resolve(null)]);
  log(`resampled to 22050 Hz mono in ${elapsed()}`);
  if (server) serverDevice = server.device === 'cuda' ? (server.gpu || 'GPU') : 'CPU';
  log(server
    ? `local analysis server found (${server.device}${server.gpu ? `, ${server.gpu}` : ''}): sections from All-In-One`
    : localServerEnabled()
      ? 'no local analysis server on port 8765: sections from LinkSeg (see tools/analysis-server)'
      : 'local analysis server not looked for on this host: sections from LinkSeg');
  // All-In-One separates the mix into stems first; that needs the full 44.1 kHz band.
  const localServer = server ? { url: LOCAL_ANALYSIS_URL, wave: await resampleForAnalysis(buffer, 44100) } : undefined;
  let allowWebGpu = webGpuAllowed();
  for (;;) {
    try {
      // Keep a copy while WebGPU is on trial: a stall there retries on WebAssembly.
      return await runInWorker(allowWebGpu ? wave.slice() : wave, allowWebGpu, { ...options, localServer }, status, elapsed);
    } catch (error) {
      if (!(error instanceof GpuStall)) throw error;
      log(`WebGPU made no progress for ${GPU_STALL_MS / 1000} s, switching to WebAssembly (${elapsed()})`);
      rememberNoWebGpu();
      allowWebGpu = false;
    }
  }
}

/** WebGPU started but produced nothing in time; the caller retries on WebAssembly. */
class GpuStall extends Error {}

function runInWorker(
  wave: Float32Array,
  allowWebGpu: boolean,
  options: { sensitivity?: number; onPartial?: (partial: PartialSongAnalysis) => void; localServer?: { url: string; wave: Float32Array } },
  status: (next: MusicAnalysisStatus) => void,
  elapsed: () => string,
): Promise<SongAnalysis & { backend: string }> {
  const w = getWorker();
  const id = nextId++;
  let phase: 'network' | 'engine' | 'inference' = 'network';
  return new Promise((resolve, reject) => {
    let watchdog = 0;
    let gpuWatchdog = 0;
    const finish = () => {
      window.clearTimeout(watchdog);
      window.clearTimeout(gpuWatchdog);
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
    };
    const kill = () => {
      finish();
      worker?.terminate();
      worker = null;
    };
    const arm = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        kill();
        log(`no progress for ${WATCHDOG_MS / 1000} s during ${phase}, stopping`);
        reject(new Error(phase === 'network'
          ? 'The models could not be downloaded. Check your connection to huggingface.co and try "Analyze again".'
          : 'The analysis stopped responding. Try "Analyze again"; if it keeps happening, reload the page.'));
      }, WATCHDOG_MS);
    };
    // Some browsers (Firefox on Windows in particular) start a WebGPU session that never returns.
    const armGpu = () => {
      if (!allowWebGpu) return;
      window.clearTimeout(gpuWatchdog);
      gpuWatchdog = window.setTimeout(() => {
        kill();
        reject(new GpuStall());
      }, GPU_STALL_MS);
    };
    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return;
      arm();
      if (message.type === 'download') {
        const { phase, loaded, total } = message.progress;
        if (phase === 'connecting') status({ phase });
        else if (phase === 'cached') status({ phase: 'loading-models' });
        else status({ phase, loaded, total });
        if (message.progress.phase !== 'downloading') log(`${message.progress.model}: ${message.progress.phase} (${elapsed()})`);
      } else if (message.type === 'partial') {
        options.onPartial?.(message.partial);
      } else if (message.type === 'loading-models') {
        phase = 'engine';
        log(`models ready, starting inference engine${allowWebGpu ? ' (trying WebGPU)' : ' (WebAssembly)'} (${elapsed()})`);
        status({ phase: 'loading-models' });
        armGpu();
      } else if (message.type === 'progress') {
        phase = 'inference';
        if (message.progress.fraction === 0 && message.progress.stage !== 'sections') log(`${message.progress.stage} on ${message.backend} (${elapsed()})`);
        // The first finished beat chunk proves the GPU path works.
        if (message.backend !== 'webgpu' || (message.progress.stage === 'beats' && message.progress.fraction > 0) || message.progress.stage === 'sections' || message.progress.stage === 'events') window.clearTimeout(gpuWatchdog);
        status({ phase: 'analyzing', ...message.progress, backend: message.backend });
      } else {
        finish();
        if (message.type === 'result') {
          log(`done in ${elapsed()} on ${message.backend}: ${message.analysis.bpm} BPM, ${message.analysis.sections.length} sections, ${message.analysis.events.length} events`);
          resolve({ ...message.analysis, backend: message.backend });
        } else if (message.superseded) {
          reject(new AnalysisSuperseded(message.message));
        } else {
          log(`failed after ${elapsed()}: ${message.message}`);
          reject(new Error(message.message));
        }
      }
    };
    const onError = (event: ErrorEvent) => {
      kill();
      log('worker error', event.message);
      reject(new Error(event.message || 'The analysis worker could not start.'));
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    cancelCurrent = () => {
      kill();
      log(`cancelled after ${elapsed()}`);
      reject(new AnalysisSuperseded('Analysis cancelled.'));
    };
    arm();
    const request: WorkerRequest = { type: 'analyze', id, wave, sensitivity: options.sensitivity ?? 0.5, allowWebGpu, localServer: options.localServer };
    w.postMessage(request, [wave.buffer]);
  });
}

/** The analysed grid as the app's (unconfirmed, never exported) beat grid, with local tempo per beat. */
export function toBeatGridPoints(analysis: Pick<SongAnalysis, 'grid' | 'bpm'>): BeatGridPoint[] {
  const grid = analysis.grid;
  return grid.map((point, i) => {
    const prev = grid[i - 1]?.time ?? point.time;
    const next = grid[i + 1]?.time ?? point.time;
    const span = (next - prev) / ((grid[i - 1] ? 1 : 0) + (grid[i + 1] ? 1 : 0) || 1);
    const bpm = span > 0 ? Number((60 / span).toFixed(1)) : analysis.bpm;
    return { id: `grid-${point.bar}-${point.beatInBar}`, timestampSeconds: Number(point.time.toFixed(4)), bar: point.bar, beat: point.beatInBar, bpm };
  });
}

const CHARACTER_TEXT: Record<SongSection['character'], string> = {
  rhythmic: 'rhythmic', melodic: 'melodic', mixed: 'rhythmic + melodic', quiet: 'quiet',
};

function describeSection(section: SongSection): string {
  const voice = section.vocals === undefined ? '' : section.vocals ? ' · vocals' : ' · no vocals';
  return `${CHARACTER_TEXT[section.character]}${voice}`;
}

function sectionCandidate(section: SongSection): TransientCandidate {
  const character = describeSection(section);
  return {
    id: `ml:section:${Math.round(section.start * 1000)}`,
    timestampSeconds: Number(section.start.toFixed(3)),
    band: 'full', eventKind: 'section',
    sectionKind: section.label === 'Instrumental' ? 'instrumental' : 'section',
    explanation: `${section.label} (${character}, energy ${Math.round(section.energy * 100)}%), until ${section.end.toFixed(1)} s. Section from the song analysis.`,
    energyScore: section.energy,
    suggestedLabel: `${section.label} (suggested)`,
    suggestedCategory: 'Structure',
    suggestedFadeIn: section.character === 'melodic' || section.character === 'quiet' ? 1.5 : 0.5,
    suggestedDelay: 0,
  };
}

const EVENT_TEXT: Record<SongEvent['kind'], { label: string; category: TransientCandidate['suggestedCategory']; fade: number }> = {
  drop: { label: 'Drop', category: 'Hit', fade: 0 },
  build: { label: 'Build', category: 'Effect', fade: 0.5 },
  breakdown: { label: 'Breakdown', category: 'Structure', fade: 2 },
};

function eventCandidate(event: SongEvent): TransientCandidate {
  const text = EVENT_TEXT[event.kind];
  return {
    id: `ml:${event.kind}:${Math.round(event.start * 1000)}`,
    sourceStemName: 'Mix',
    timestampSeconds: Number(event.start.toFixed(3)),
    band: event.kind === 'drop' ? 'low' : 'full', eventKind: 'section',
    sectionKind: event.kind === 'breakdown' ? 'section' : event.kind,
    explanation: `${event.reason} Runs until ${event.end.toFixed(1)} s.`,
    energyScore: Number(event.confidence.toFixed(2)),
    suggestedLabel: `${text.label} (suggested)`,
    suggestedCategory: text.category,
    suggestedFadeIn: text.fade,
    suggestedDelay: 0,
  };
}

const MOMENT_CATEGORY: Record<SongMoment['kind'], TransientCandidate['suggestedCategory']> = {
  accent: 'Hit', crescendo: 'Effect', solo: 'Effect', entry: 'Effect', stop: 'Effect', return: 'Hit', 'double-time': 'Effect', 'half-time': 'Effect', drop: 'Hit', fill: 'Hit', pattern: 'Effect', 'key-change': 'Effect', crash: 'Hit', roll: 'Effect',
};

function momentCandidate(moment: SongMoment): TransientCandidate {
  return {
    id: `ml:moment:${moment.kind}:${Math.round(moment.time * 1000)}`,
    sourceStemName: moment.sourceName ?? ({ drums:'Drums', bass:'Bass', vocals:'Vocals', melody:'Other', band:'Mix' })[moment.source],
    timestampSeconds: Number(moment.time.toFixed(3)),
    band: moment.source === 'bass' ? 'low' : 'full', eventKind: 'section', sectionKind: 'section',
    explanation: moment.reason,
    energyScore: Number(moment.strength.toFixed(2)),
    suggestedLabel: `${moment.label} (suggested)`,
    suggestedCategory: MOMENT_CATEGORY[moment.kind],
    suggestedFadeIn: moment.kind === 'accent' || moment.kind === 'stop' || moment.kind === 'return' || moment.kind === 'fill' ? 0 : 0.3,
    suggestedDelay: 0,
  };
}

/**
 * Key changes land where a section starts: a chart that announces one puts it exactly there, and a
 * key change heard within two bars of a section start moves to it (the harmony is measured over
 * whole bars, so the heard one can be a bar or two early or late).
 */
export function placeKeyChanges(moments: SongMoment[], sections: SongAnalysis['sections'], analysis: Pick<SongAnalysis, 'bpm' | 'beatsPerBar'>): SongMoment[] {
  const bar = analysis.bpm > 0 ? (60 / analysis.bpm) * (analysis.beatsPerBar || 4) : 2;
  const out = moments.map((m) => ({ ...m }));
  const heard = out.filter((m) => m.kind === 'key-change');
  for (const section of sections.filter((s) => s.keyChange !== undefined)) {
    const near = heard.filter((m) => Math.abs(m.time - section.start) <= 4 * bar).sort((a, b) => Math.abs(a.time - section.start) - Math.abs(b.time - section.start))[0];
    const to = section.keyChange ? ` → ${section.keyChange}` : '';
    if (near) {
      near.time = section.start;
      if (to && !near.label.includes('→')) near.label = `Key change${to}`;
      near.reason = `The chart announces a key change at ${section.label}. ${near.reason}`;
    } else {
      out.push({ time: section.start, kind: 'key-change', source: 'melody', level: 1, label: `Key change${to}`, strength: 1,
        reason: `The chart announces a key change at ${section.label}.` });
    }
  }
  for (const m of heard) {
    const start = sections.map((s) => s.start).filter((t) => Math.abs(t - m.time) <= 2 * bar).sort((a, b) => Math.abs(a - m.time) - Math.abs(b - m.time))[0];
    if (start !== undefined) m.time = start;
  }
  return out.sort((a, b) => a.time - b.time);
}

/**
 * Every section becomes a cue. A drop or build on a section's first bar is folded into that cue
 * ("Chorus · Drop") instead of being a second suggestion; elsewhere it stays a suggestion to review.
 */
export function toStructureCandidates(analysis: SongAnalysis, sensitivity = 0.5): TransientCandidate[] {
  const sections = analysis.sections.filter((s) => s.label !== 'Silence' && s.end - s.start >= (s.label === 'Outro' ? 0.5 : 2));
  const folded = new Set<SongEvent>();
  const moments = placeKeyChanges(detailedMoments(analysis, cueMoments(analysis, analysis.moments ?? []), sensitivity), sections, analysis);
  const foldedMoments = new Set<SongMoment>();
  const sectionCues = sections.map((section) => {
    const candidate = sectionCandidate(section);
    // Moments on the section's first beat belong to its cue: a big one names it ("Chorus · Back in"),
    // a finer one (the groove changing as the section starts) only explains it.
    for (const moment of moments.filter((m) => Math.abs(m.time - section.start) < (m.kind === 'accent' ? 0.2 : 0.6))) {
      foldedMoments.add(moment);
      if (moment.openingKick && Math.abs(moment.time-section.start)<0.1) {
        candidate.openingKick = true;
        candidate.timestampSeconds = moment.time;
      }
      if (moment.level === 1 || ['solo', 'roll', 'pattern'].includes(moment.kind)) {
        candidate.suggestedLabel = candidate.suggestedLabel.replace(' (suggested)', ` · ${moment.label} (suggested)`);
      }
      candidate.explanation += ` ${moment.reason}`;
    }
    const event = analysis.events.find((e) => e.kind !== 'breakdown' && Math.abs(e.start - section.start) < 1);
    if (event) {
      folded.add(event);
      const text = EVENT_TEXT[event.kind];
      candidate.suggestedLabel = candidate.suggestedLabel.replace(' (suggested)', ` · ${text.label} (suggested)`);
      candidate.suggestedCategory = text.category;
      candidate.suggestedFadeIn = text.fade;
      candidate.explanation += ` ${event.reason}`;
    }
    return candidate;
  });
  const events = analysis.events
    .filter((event) => !folded.has(event))
    .filter((event) => event.kind !== 'breakdown' || !sections.some((s) => Math.abs(s.start - event.start) < 1))
    .map(eventCandidate);
  const extra = moments
    .filter((m) => !foldedMoments.has(m))
    .filter((m) => {
      // A moment on a drop or build already suggested adds to that suggestion.
      const event = events.find((e) => Math.abs(e.timestampSeconds - m.time) < (m.kind === 'accent' ? 0.2 : 0.5));
      if (!event) return true;
      event.suggestedLabel = event.suggestedLabel.replace(/ \(suggested\)$/, ` · ${m.label} (suggested)`);
      const source = momentCandidate(m).sourceStemName;
      if (source && source !== 'Mix') event.sourceStemName = [...new Set([event.sourceStemName, source])].join(' + ');
      event.explanation += ` ${m.reason}`;
      return false;
    })
    .map(momentCandidate);
  return [...sectionCues, ...events, ...extra].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
}

/** Short status line for the analysis panel. */
export function describeStatus(status: MusicAnalysisStatus): string {
  switch (status.phase) {
    case 'preparing': return 'Preparing the audio…';
    case 'connecting': return 'Connecting to the model server (huggingface.co)…';
    case 'downloading': {
      const mb = (n: number) => (n / 1e6).toFixed(0);
      if (!status.total) return 'Downloading analysis models · ' + mb(status.loaded) + ' MB…';
      return `Downloading analysis models (first time only): ${mb(status.loaded)} / ${mb(status.total)} MB…`;
    }
    case 'loading-models': return 'Starting the analysis engine…';
    case 'analyzing': {
      if (status.stage === 'spectrogram') return 'Reading the audio…';
      if (status.stage === 'events') return 'Finding musical moments…';
      if (status.stage === 'beats') {
        const engine = status.backend === 'webgpu' ? 'GPU' : 'CPU';
        return 'Tracking beats · Browser ' + engine;
      }
      if (status.localPhase === 'fallback') return 'Local analysis unavailable · Switching to LinkSeg in the browser…';
      if (!status.server) return 'Finding sections · LinkSeg in the browser';
      if (status.localPhase === 'queued') return 'Waiting for the local server…';
      if (status.localPhase === 'returning') return 'Receiving tracks from the local server…';
      const task = status.localPhase === 'separating' ? 'Separating tracks'
        : status.localPhase === 'drums' ? 'Detecting drum hits'
        : status.localPhase === 'structure' ? 'Finding sections with All-In-One' : 'Analyzing the song';
      return task + ' · Local server (' + status.server + ')';
    }
  }
}

/** What to tell the user when the models fail; the basic suggestions are shown either way. */
export function modelFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const prefix = 'Beat and structure models unavailable, showing basic suggestions.';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return `${prefix} The models could not be downloaded: check the internet connection and analyze again.`;
  }
  return raw ? `${prefix} ${raw}` : prefix;
}
