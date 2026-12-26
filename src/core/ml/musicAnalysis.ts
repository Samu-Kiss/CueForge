import { partLevel, spotlights } from './spotlights';
// Full song analysis on mono 22050 Hz audio:
//   1. Beat This! log-mel spectrogram -> beats and downbeats (ONNX)
//   2. LinkSeg per-beat windows -> labelled sections (ONNX)
//   3. Bar features from the same spectrogram -> drops, builds, breakdowns, section character
// The ONNX calls are injected so the pipeline runs in a worker in the app and with fakes in tests.

import { buildLinkSegWindows } from '../../vendor/linkseg-web/windows';
import { melForWindows, LINKSEG_MEL_FRAMES, LINKSEG_N_MELS } from '../../vendor/linkseg-web/mel';
import { linksegDecode, LINKSEG_LABELS } from '../../vendor/linkseg-web/decode';
import { LABEL_NAMES, toSections } from '../../vendor/linkseg-web/types';
import { BEAT_THIS_SR, beatThisSpectrogram } from './beatThisFrontend';
import { BeatChunkRunner, trackBeats } from './beatThis';
import { BarFeatures, barsFromBeats, computeBarFeatures, estimateBeatPeriod, normaliseBarFeatures } from './songFeatures';
import { buildBeatGrid, GridBeat } from './beatGrid';
import { alignSectionsToVocals, VocalEnvelope, vocalEntries } from './vocalPickups';
import { detectMoments, type SongMoment } from './moments/detectMoments';
import { envelopesFromMix, envelopesFromStems, toEnvelopeRate, type DrumHits } from './moments/sourceEnvelopes';

/** Separated parts at the envelope rate (22050 Hz, from the local server), for the musical moments. */
export type PartStems = Partial<Record<'drums' | 'bass' | 'other' | 'vocals', Float32Array>>;
import { describeSections, detectEvents, refineSections, SongEvent, SongSection } from './songStructure';

export type LinkSegRunner = (mel: Float32Array, count: number) => Promise<{ bound: Float32Array; label: Float32Array }>;

export interface SongAnalysis {
  durationSeconds: number;
  bpm: number;
  /** Beats found by the network (seconds). */
  beats: number[];
  /** Continuous, bar-numbered grid including beats filled in through beatless passages. */
  grid: GridBeat[];
  downbeats: number[];
  /** Most common number of beats per bar. */
  beatsPerBar: number;
  sections: SongSection[];
  events: SongEvent[];
  /** Per-bar features normalised to the song (0..1), for energy curves and debugging. */
  bars: BarFeatures[];
  /** Where the voice comes in after a silence (s), when a vocal stem was available. */
  vocalEntries?: number[];
  /** Drums coming in, stops, double time, fills, key changes... all levels; filter by sensitivity to show. */
  moments?: SongMoment[];
  /** Drum hits by class from the local server's drum transcription (ADTOF), kept for re-analysis with stems. */
  drumHits?: DrumHits;
}

export type AnalysisStage = 'spectrogram' | 'beats' | 'sections' | 'events';
export interface AnalysisProgress {
  stage: AnalysisStage;
  fraction: number;
  localPhase?: 'queued' | 'separating' | 'structure' | 'drums' | 'returning' | 'fallback';
}

export interface AnalyzeSongOptions {
  sensitivity?: number;
  /** LinkSeg peak-picking half-window in seconds; smaller gives more sections (default 8). */
  sectionWindowSeconds?: number;
  onProgress?: (p: AnalysisProgress) => void;
  /** Early results, so the UI can show the grid before sections are ready. */
  onPartial?: (partial: PartialSongAnalysis) => void;
  /**
   * Sections from somewhere better than LinkSeg (the local All-In-One server). Return null to
   * fall back to LinkSeg, e.g. when the server is not running.
   */
  sectionSource?: (wave22k: Float32Array, beats: number[]) => Promise<{ sections: { start: number; end: number; label: string }[]; vocals?: VocalEnvelope; stems?: PartStems; drumHits?: DrumHits | null } | null>;
}

export type PartialSongAnalysis =
  | { stage: 'beats'; bpm: number; beatsPerBar: number; grid: GridBeat[] }
  | { stage: 'sections'; sections: { start: number; end: number; label: string }[] };

export async function runLinkSeg(wave22k: Float32Array, beats: number[], run: LinkSegRunner, windowSeconds = 8) {
  const duration = wave22k.length / BEAT_THIS_SR;
  if (beats.length < 4) return [{ start: 0, end: duration, label: 'Song' }];
  const { beatTimes, windows } = buildLinkSegWindows(beats, wave22k);
  if (windows.length < 4) return [{ start: 0, end: duration, label: 'Song' }];
  const mel = melForWindows(windows);
  if (mel.length !== windows.length * LINKSEG_N_MELS * LINKSEG_MEL_FRAMES) throw new Error('Invalid LinkSeg input');
  const { bound, label } = await run(mel, windows.length);
  const raw = linksegDecode(bound, label, beatTimes, duration, Object.keys(LINKSEG_LABELS).length, windowSeconds, windowSeconds, 0);
  return toSections({ times: raw.times, labels: raw.labels.map((l) => LABEL_NAMES[l] ?? l) });
}

export async function analyzeSong(
  wave22k: Float32Array,
  runBeats: BeatChunkRunner,
  runLinkSegModel: LinkSegRunner,
  options: AnalyzeSongOptions = {},
): Promise<SongAnalysis> {
  const progress = options.onProgress ?? (() => undefined);
  const durationSeconds = wave22k.length / BEAT_THIS_SR;
  progress({ stage: 'spectrogram', fraction: 0 });
  const { data: spect, frames } = beatThisSpectrogram(wave22k);
  progress({ stage: 'beats', fraction: 0 });
  const tracked = await trackBeats(spect, frames, runBeats, (done, total) => progress({ stage: 'beats', fraction: done / total }));
  const beats = tracked.beats;
  const period = estimateBeatPeriod(beats);
  const bpm = period > 0 ? Number((60 / period).toFixed(2)) : 0;
  const { grid, beatsPerBar, downbeats } = buildBeatGrid(beats, tracked.downbeatLogits, durationSeconds);
  options.onPartial?.({ stage: 'beats', bpm, beatsPerBar, grid });

  progress({ stage: 'sections', fraction: 0 });
  const external = options.sectionSource ? await options.sectionSource(wave22k, beats) : null;
  const rawSections = external?.sections ?? await runLinkSeg(wave22k, beats, runLinkSegModel, options.sectionWindowSeconds ?? 8);
  options.onPartial?.({ stage: 'sections', sections: rawSections });

  progress({ stage: 'events', fraction: 0 });
  const bars = normaliseBarFeatures(computeBarFeatures(spect, frames, barsFromBeats(grid.map((g) => g.time), downbeats, durationSeconds, beatsPerBar)));
  progress({ stage: 'events', fraction: 0.25 });
  const refined = refineSections(rawSections, bars);
  const entries = external?.vocals ? vocalEntries(external.vocals) : undefined;
  const aligned = entries ? alignSectionsToVocals(refined, entries, grid.map((g) => g.time), beatsPerBar) : refined;
  const sections = describeSections(aligned, bars);
  const events = detectEvents(bars, { sensitivity: options.sensitivity, boundaries: refined.slice(1).map((s) => s.start) });
  progress({ stage: 'events', fraction: 0.5 });
  const moments = songMoments(external?.stems && Object.keys(external.stems).length ? envelopesFromStems(external.stems) : envelopesFromMix(toEnvelopeRate(wave22k, BEAT_THIS_SR)), grid, beatsPerBar, external?.drumHits ?? undefined);
  progress({ stage: 'events', fraction: 0.75 });
  if (external?.stems) {
    const parts = external.stems;
    moments.push(...spotlights((['vocals','drums','bass','other'] as const).flatMap(key => {
      const samples = parts[key];
      return samples ? [partLevel(key === 'other' ? 'Instrument' : key[0].toUpperCase()+key.slice(1),
        key === 'other' ? 'melody' : key, [samples], 22050)] : [];
    })));
  }
  progress({ stage: 'events', fraction: 1 });
  const drumHits = external?.drumHits ?? undefined;
  return { durationSeconds, bpm, beats, grid, downbeats, beatsPerBar, sections, events, bars, moments, ...(entries ? { vocalEntries: entries } : {}), ...(drumHits ? { drumHits } : {}) };
}

/** Moments on the analysed grid, starting bars at the first downbeat. */
export function songMoments(env: Parameters<typeof detectMoments>[0], grid: GridBeat[], beatsPerBar: number, drumHits?: DrumHits): SongMoment[] {
  if (drumHits) env.drumHits = drumHits;
  const first = Math.max(0, grid.findIndex((g) => g.beatInBar === 1));
  return detectMoments(env, grid.map((g) => g.time), beatsPerBar, first);
}

/** Re-run only the drop/build/breakdown rules, e.g. after the sensitivity slider moves. No model call. */
export function withSensitivity(analysis: SongAnalysis, sensitivity: number): SongAnalysis {
  const boundaries = analysis.sections.slice(1).map((s) => s.start);
  return { ...analysis, events: detectEvents(analysis.bars, { sensitivity, boundaries }) };
}

export const MODEL_ATTRIBUTION =
  'Beats: Beat This! (Foscarin, Schlüter, Widmer; MIT). Sections: LinkSeg (Buisson, McFee, Essid; CC-BY 4.0), or All-In-One (Kim, Nam; MIT) when the local analysis server runs.';
