// Main-thread side of the ML song analysis: resampling, the worker, and conversion of the
// result into the app's beat grid and review-shelf candidates.

import { BeatGridPoint } from '../../types/cueforge';
import { TransientCandidate } from '../multiBandAnalysis';
import { BEAT_THIS_SR } from './beatThisFrontend';
import type { AnalysisProgress, SongAnalysis } from './musicAnalysis';
import type { DownloadProgress } from './modelStore';
import type { WorkerRequest, WorkerResponse } from './musicAnalysis.worker';
import type { SongEvent, SongSection } from './songStructure';

export type { SongAnalysis } from './musicAnalysis';
export { MODEL_ATTRIBUTION, withSensitivity } from './musicAnalysis';
export { mixStems, refineWithStems, type StemInput } from './stemFusion';

export type MusicAnalysisStatus =
  | { phase: 'downloading'; loaded: number; total: number }
  | { phase: 'analyzing'; stage: AnalysisProgress['stage']; fraction: number; backend?: string };

/** Mono 22050 Hz copy of the buffer. OfflineAudioContext downmixes stereo as (L + R) / 2, like beat_this. */
export async function resampleForAnalysis(buffer: AudioBuffer): Promise<Float32Array> {
  const frames = Math.max(1, Math.ceil(buffer.duration * BEAT_THIS_SR));
  const context = new OfflineAudioContext(1, frames, BEAT_THIS_SR);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  const rendered = await context.startRendering();
  return rendered.getChannelData(0).slice();
}

let worker: Worker | null = null;
let nextId = 1;

function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('./musicAnalysis.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Analyse a decoded song. Models download on first use (about 190 MB) and are cached by the browser. */
export async function analyzeSongWithModels(
  buffer: AudioBuffer,
  options: { sensitivity?: number; onStatus?: (status: MusicAnalysisStatus) => void } = {},
): Promise<SongAnalysis & { backend: string }> {
  const wave = await resampleForAnalysis(buffer);
  const w = getWorker();
  const id = nextId++;
  const downloads = new Map<string, DownloadProgress>();
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.id !== id) return;
      if (message.type === 'download') {
        downloads.set(message.progress.model, message.progress);
        const all = [...downloads.values()];
        options.onStatus?.({ phase: 'downloading', loaded: all.reduce((s, p) => s + p.loaded, 0), total: all.reduce((s, p) => s + p.total, 0) });
      } else if (message.type === 'progress') {
        options.onStatus?.({ phase: 'analyzing', stage: message.progress.stage, fraction: message.progress.fraction, backend: message.backend });
      } else {
        w.removeEventListener('message', onMessage);
        w.removeEventListener('error', onError);
        if (message.type === 'result') resolve({ ...message.analysis, backend: message.backend });
        else reject(new Error(message.message));
      }
    };
    const onError = (event: ErrorEvent) => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      worker?.terminate();
      worker = null;
      reject(new Error(event.message || 'The analysis worker stopped.'));
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    const request: WorkerRequest = { type: 'analyze', id, wave, sensitivity: options.sensitivity ?? 0.5 };
    w.postMessage(request, [wave.buffer]);
  });
}

/** The analysed grid as the app's (unconfirmed, never exported) beat grid, with local tempo per beat. */
export function toBeatGridPoints(analysis: SongAnalysis): BeatGridPoint[] {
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
    explanation: `${section.label} (${character}, energy ${Math.round(section.energy * 100)}%), until ${section.end.toFixed(1)} s. Section and label from LinkSeg.`,
    energyScore: section.energy,
    suggestedLabel: `${section.label} · ${character} (suggested)`,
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

/** Review-shelf suggestions: LinkSeg sections plus drops, builds and breakdowns. */
export function toStructureCandidates(analysis: SongAnalysis): TransientCandidate[] {
  const sections = analysis.sections.filter((s) => s.label !== 'Silence' && s.end - s.start >= 2);
  const events = analysis.events.map((event) => {
    const candidate = eventCandidate(event);
    // A drop or build usually starts a new section: keep the section name in the label.
    const section = sections.find((s) => Math.abs(s.start - event.start) < 1);
    if (section && event.kind !== 'breakdown') {
      candidate.suggestedLabel = `${EVENT_TEXT[event.kind].label} · ${section.label} (suggested)`;
      candidate.explanation += ` Section: ${section.label}, ${describeSection(section)}.`;
    }
    return candidate;
  });
  const kept = sections
    .filter((s) => !events.some((e) => Math.abs(e.timestampSeconds - s.start) < 1))
    .map(sectionCandidate);
  return [...kept, ...events].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
}

/** Short status line for the analysis panel. */
export function describeStatus(status: MusicAnalysisStatus): string {
  if (status.phase === 'downloading') {
    const mb = (n: number) => (n / 1e6).toFixed(0);
    return `Downloading analysis models (first time only): ${mb(status.loaded)} / ${mb(status.total)} MB…`;
  }
  const stage = { spectrogram: 'Reading the audio', beats: 'Tracking beats and downbeats', sections: 'Finding song sections', events: 'Finding drops and builds' }[status.stage];
  return `${stage}…${status.stage === 'beats' ? ` ${Math.round(status.fraction * 100)}%` : ''}`;
}
