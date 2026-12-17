import { partLevel, spotlights } from './spotlights';
import { soloMoments } from './cueMoments';
// Uses separated stems, when the user has them, to sharpen what the full-mix analysis guesses:
// whether drums and bass are playing, whether a voice is present. The models still run on the
// full mix (they are trained on mixes), and the bar grid comes from them.

import type { BarFeatures, StemPresence } from './songFeatures';
import type { SongAnalysis } from './musicAnalysis';
import { describeSections, detectEvents } from './songStructure';
import { applyBiquadFilter } from '../multiBandAnalysis';
import { alignSectionsToVocals, rmsEnvelope, vocalEntries } from './vocalPickups';
import { songMoments, type PartStems } from './musicAnalysis';
import { envelopesFromStems, toEnvelopeRate } from './moments/sourceEnvelopes';

export type StemRole = 'drums' | 'bass' | 'vocals' | 'other' | 'custom';

export interface StemInput {
  type: StemRole;
  name?: string;
  channels: Float32Array[];
  sampleRate: number;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.round(p * (sorted.length - 1)))] : 0;
}

/** RMS of each bar, scaled to the stem's own loud bars (0..1). Silent bars are 0. */
export function stemBarLevels(stem: StemInput, bars: { start: number; end: number }[]): number[] {
  const length = stem.channels[0]?.length ?? 0;
  const rms = bars.map(({ start, end }) => {
    const from = Math.max(0, Math.floor(start * stem.sampleRate));
    const to = Math.min(length, Math.floor(end * stem.sampleRate));
    if (to <= from) return 0;
    let sum = 0;
    for (const channel of stem.channels) for (let i = from; i < to; i += 4) sum += channel[i] * channel[i];
    return Math.sqrt(sum / (Math.ceil((to - from) / 4) * stem.channels.length));
  });
  const max = Math.max(0, ...rms);
  // A stem that only plays briefly must not have its noise floor blown up to "present".
  const reference = Math.max(percentile(rms, 0.9), 0.25 * max, 1e-4);
  return rms.map((v) => (v < 3e-4 ? 0 : Math.min(1, v / reference)));
}

/** Per-bar presence of each stem role, averaging stems of the same role ('custom' counts as 'other'). */
export function stemPresence(stems: StemInput[], bars: { start: number; end: number }[]): StemPresence[] {
  const groups = new Map<keyof StemPresence, number[][]>();
  const add = (role: keyof StemPresence, levels: number[]) => groups.set(role, [...(groups.get(role) ?? []), levels]);
  for (const stem of stems) {
    const role = (stem.type === 'custom' ? 'other' : stem.type) as keyof StemPresence;
    add(role, stemBarLevels(stem, bars));
    // The kick is the drum part that carries a drop; snare rolls in a build must not count as bass.
    if (stem.type === 'drums') {
      const kick = { ...stem, channels: stem.channels.map((c) => applyBiquadFilter(c, stem.sampleRate, 'lowpass', 150)) };
      add('kick', stemBarLevels(kick, bars));
    }
  }
  return bars.map((_, i) => {
    const out: StemPresence = {};
    for (const [role, levels] of groups) out[role] = levels.reduce((s, l) => s + l[i], 0) / levels.length;
    return out;
  });
}

/**
 * Blend stem presence into the bar features the rules read: bass and kick drive `low`, drums
 * drive `flux` (how rhythmic a bar is). Stems are weighted more than the mix estimate because
 * they measure the instrument directly.
 */
export function fuseStems(bars: BarFeatures[], presence: StemPresence[]): BarFeatures[] {
  return bars.map((bar, i) => {
    const p = presence[i] ?? {};
    const lowSources = [p.bass, p.kick].filter((v): v is number => v !== undefined);
    const low = lowSources.length ? 0.35 * bar.low + 0.65 * Math.max(...lowSources) : bar.low;
    const flux = p.drums !== undefined ? 0.4 * bar.flux + 0.6 * p.drums : bar.flux;
    return { ...bar, low, flux, stems: p };
  });
}

/** Re-run the rules with stems. Sections keep LinkSeg's boundaries and labels. */
export function refineWithStems(analysis: SongAnalysis, stems: StemInput[], sensitivity: number): SongAnalysis {
  if (!stems.length || !analysis.bars.length) return analysis;
  const bars = fuseStems(analysis.bars.map(({ stems: _unused, ...bar }) => bar), stemPresence(stems, analysis.bars));
  const plain = analysis.sections.map(({ start, end, label }) => ({ start, end, label }));
  // The user's own vocal stem beats the server's separated one for finding where the singer comes in.
  const vocals = stems.filter((s) => s.type === 'vocals' && s.channels.length);
  const entries = vocals.length ? vocalEntries(rmsEnvelope(mixStems(vocals)!.channels[0], vocals[0].sampleRate)) : analysis.vocalEntries;
  const aligned = entries ? alignSectionsToVocals(plain, entries, analysis.grid.map((g) => g.time), analysis.beatsPerBar) : plain;
  const parts = partStems(stems);
  const levels = stems.filter(s=>s.channels.length).map(stem => {
    const source = stem.type === 'other' || stem.type === 'custom' ? 'melody' : stem.type;
    const raw = source === 'melody' ? stem.name?.replace(/\.[^.]+$/, '').split(/\s+-\s+/).at(-1) || 'Instrument' : source;
    return partLevel(raw[0].toUpperCase()+raw.slice(1),source,stem.channels,stem.sampleRate);
  });
  const leads = spotlights(levels, analysis.beatsPerBar * 60 / (analysis.bpm || 120));
  const instruments = stems.flatMap(stem => {
    const match = stem.name?.match(/(?:^|[ _-])(guitar|guitarra|piano|sax|violin|synth|keys|trumpet)(?:[ _.-]|$)/i);
    if (!match || !['other','custom'].includes(stem.type)) return [];
    return [{ name: match[1][0].toUpperCase() + match[1].slice(1).toLowerCase(), levels: stemBarLevels(stem, bars) }];
  });
  return {
    ...analysis,
    bars,
    sections: describeSections(aligned, bars),
    events: detectEvents(bars, { sensitivity, boundaries: plain.slice(1).map((s) => s.start) }),
    ...(entries ? { vocalEntries: entries } : {}),
    ...(parts ? { moments: [...songMoments(envelopesFromStems(parts), analysis.grid, analysis.beatsPerBar, analysis.drumHits), ...leads, ...soloMoments(bars, instruments).filter(m=>!leads.some(l=>Math.abs(m.time-l.time)<2))] } : {}),
  };
}

/** The user's stems by part, at the envelope rate; null without drums, bass or melody stems. */
function partStems(stems: StemInput[]): PartStems | null {
  const parts: PartStems = {};
  for (const part of ['drums', 'bass', 'vocals', 'other'] as const) {
    const mine = stems.filter((s) => (part === 'other' ? s.type === 'other' || s.type === 'custom' : s.type === part) && s.channels.length);
    const mixed = mine.length ? mixStems(mine) : null;
    if (mixed) parts[part] = toEnvelopeRate(mixed.channels[0], mixed.sampleRate);
  }
  return parts.drums || parts.bass || parts.other || parts.vocals ? parts : null;
}

/** Equal-weight mix of the stems, for when there is no full-mix file. */
export function mixStems(stems: StemInput[]): { channels: Float32Array[]; sampleRate: number } | null {
  const usable = stems.filter((s) => s.channels.length);
  if (!usable.length) return null;
  const sampleRate = usable[0].sampleRate;
  const same = usable.filter((s) => s.sampleRate === sampleRate);
  const length = Math.max(...same.map((s) => s.channels[0].length));
  const out = new Float32Array(length);
  for (const stem of same) {
    for (const channel of stem.channels) {
      const w = 1 / stem.channels.length;
      for (let i = 0; i < channel.length; i++) out[i] += channel[i] * w;
    }
  }
  // Sum, not average: stems add up to the mix. Only scale down if it would clip.
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 1) for (let i = 0; i < length; i++) out[i] /= peak;
  return { channels: [out], sampleRate };
}
