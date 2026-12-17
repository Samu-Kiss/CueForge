// Rules for drops, builds and breakdowns, and the rhythmic/melodic character of each section.
// They run on bar-level features normalised per song (see songFeatures.ts), on top of the
// beat grid from Beat This and the sections from LinkSeg. No pretrained model labels drops or
// builds, so these are explainable heuristics, and every result is a suggestion to review.

import { BarFeatures } from './songFeatures';

export type SectionCharacter = 'rhythmic' | 'melodic' | 'mixed' | 'quiet';

export interface SongSection {
  start: number;
  end: number;
  /** LinkSeg label: Intro, Verse, Chorus, Bridge, Instrumental, Outro or Silence. */
  label: string;
  character: SectionCharacter;
  /** Average intensity of the section, 0..1 relative to the rest of the song. */
  energy: number;
  /** Whether a voice is present, known only when a vocal stem is loaded. */
  vocals?: boolean;
  /** A chord chart announces a key change where this section starts: the new key, or "" when not written. */
  keyChange?: string;
}

export type SongEventKind = 'drop' | 'build' | 'breakdown';

export interface SongEvent {
  kind: SongEventKind;
  start: number;
  /** End of the build/breakdown (the drop itself for a build). */
  end: number;
  /** 0..1 */
  confidence: number;
  reason: string;
}

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
const avg = (bars: BarFeatures[], key: keyof Pick<BarFeatures, 'low' | 'mid' | 'high' | 'loudness' | 'flux'>) => mean(bars.map((b) => b[key]));
export const barEnergy = (b: BarFeatures) => 0.45 * b.loudness + 0.35 * b.low + 0.2 * b.flux;
const tension = (b: BarFeatures) => 0.5 * b.high + 0.5 * b.flux;

export interface StructureOptions {
  /** 0..1; higher proposes more events. */
  sensitivity?: number;
  /** Section boundaries (seconds) to snap builds to. */
  boundaries?: number[];
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.round(p * (sorted.length - 1)))];
}

/**
 * Drops: the bass jumps and stays up for two bars, landing in one of the most energetic parts
 * of the song. A bass entry into a mid-energy part (a verse) is a section change, not a drop.
 */
export function detectDrops(bars: BarFeatures[], sensitivity = 0.5): { bar: number; score: number }[] {
  const s = Math.max(0, Math.min(1, sensitivity));
  const lowJump = 0.42 - 0.2 * s;
  const energies = bars.map(barEnergy);
  const highEnergy = percentile(energies, 0.75 - 0.15 * s) - 0.05;
  const found: { bar: number; score: number }[] = [];
  for (let i = 2; i < bars.length - 1; i++) {
    const before = bars.slice(Math.max(0, i - 2), i);
    const after = bars.slice(i, i + 2);
    const dLow = avg(after, 'low') - avg(before, 'low');
    const energyAfter = mean(after.map(barEnergy));
    const dEnergy = energyAfter - mean(before.map(barEnergy));
    // The new level must hold: both bars after the change carry bass.
    const sustained = Math.min(...after.map((b) => b.low)) >= 0.5;
    if (dLow >= lowJump && sustained && energyAfter >= highEnergy && dEnergy > -0.1) {
      found.push({ bar: i, score: dLow + Math.max(0, dEnergy) + (energyAfter - highEnergy) });
    }
  }
  // Nearby peaks share a drop unless the bass receded for a new build.
  const chosen: { bar: number; score: number }[] = [];
  for (const cand of [...found].sort((a, b) => b.score - a.score)) {
    const duplicate = chosen.some((c) => {
      const first = Math.min(c.bar, cand.bar);
      const last = Math.max(c.bar, cand.bar);
      if (last - first >= 8) return false;
      const reset = Math.min(bars[first].low, bars[last].low) - lowJump;
      for (let i = first + 2; i < last - 1; i++) {
        if (bars[i].low <= reset && bars[i + 1].low <= reset) return false;
      }
      return true;
    });
    if (!duplicate) chosen.push(cand);
  }
  return chosen.sort((a, b) => a.bar - b.bar);
}

/**
 * Build before a drop: bars with the bass held back while hats, snares, risers or noise keep
 * rising. Returns the first bar of the build, or -1.
 */
export function findBuildStart(bars: BarFeatures[], dropBar: number, boundaryBars: number[] = []): { start: number; rise: number } | null {
  if (dropBar < 2) return null;
  const dropLow = Math.min(bars[dropBar].low, bars[dropBar + 1]?.low ?? bars[dropBar].low);
  // A build bar holds the bass back but has something rising in it: percussion, hats or noise.
  const held = (b: BarFeatures) => b.low <= dropLow - 0.25 && tension(b) >= 0.25;
  let start = dropBar - 1;
  if (!held(bars[start])) return null;
  const maxBars = 32;
  while (start > 0 && dropBar - start < maxBars) {
    const prev = bars[start - 1];
    // Walk back while the bass stays out and the tension does not go up going backwards.
    if (!held(prev) || tension(prev) > tension(bars[start]) + 0.12) break;
    start--;
  }
  // Prefer a structural boundary (LinkSeg) close to the detected start.
  const near = boundaryBars.filter((b) => b < dropBar && Math.abs(b - start) <= 2);
  if (near.length) start = near.reduce((best, b) => (Math.abs(b - start) < Math.abs(best - start) ? b : best));
  const rise = tension(bars[dropBar - 1]) - tension(bars[start]);
  const length = dropBar - start;
  if (length < 2 || rise < 0.12) return null;
  return { start, rise };
}

/** Breakdowns: four or more bars with little percussion and little bass. */
export function detectBreakdowns(bars: BarFeatures[], exclude: Set<number>): { start: number; end: number }[] {
  const quiet = bars.map((b, i) => {
    if (exclude.has(i)) return false;
    // With stems we can see directly that drums and bass dropped out.
    if (b.stems?.drums !== undefined && b.stems?.bass !== undefined) return b.stems.drums < 0.25 && b.stems.bass < 0.3;
    return b.flux < 0.35 && b.low < 0.4;
  });
  const runs: { start: number; end: number }[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (!quiet[i]) continue;
    let j = i;
    while (j + 1 < bars.length && quiet[j + 1]) j++;
    // A breakdown sits between louder parts; a quiet song start or end is an intro/outro.
    if (j - i + 1 >= 4 && i > 0 && j < bars.length - 1) runs.push({ start: i, end: j + 1 });
    i = j;
  }
  return runs;
}

export function characterOf(bars: BarFeatures[]): SectionCharacter {
  if (!bars.length) return 'quiet';
  const stemMean = (key: 'drums' | 'vocals' | 'other') => {
    const values = bars.map((b) => b.stems?.[key]).filter((v): v is number => v !== undefined);
    return values.length ? mean(values) : undefined;
  };
  const drums = stemMean('drums');
  if (drums !== undefined) {
    const tonal = Math.max(stemMean('vocals') ?? 0, stemMean('other') ?? 0);
    if (drums < 0.15 && tonal < 0.15) return 'quiet';
    if (drums >= 0.45) return tonal >= 0.45 ? 'mixed' : 'rhythmic';
    return tonal >= 0.3 ? 'melodic' : 'mixed';
  }
  const flux = avg(bars, 'flux');
  const mid = avg(bars, 'mid');
  const loud = avg(bars, 'loudness');
  if (loud < 0.15 && flux < 0.2 && mid < 0.25) return 'quiet';
  if (flux >= 0.5) return 'rhythmic';
  if (flux < 0.35 && mid >= 0.35) return 'melodic';
  return 'mixed';
}

export function detectEvents(bars: BarFeatures[], options: StructureOptions = {}): SongEvent[] {
  const sensitivity = options.sensitivity ?? 0.5;
  const boundaryBars = (options.boundaries ?? []).map((t) => nearestBar(bars, t)).filter((i) => i >= 0);
  const events: SongEvent[] = [];
  const used = new Set<number>();
  for (const drop of detectDrops(bars, sensitivity)) {
    const build = findBuildStart(bars, drop.bar, boundaryBars);
    const dropStart = bars[drop.bar].start;
    events.push({
      kind: 'drop', start: dropStart, end: bars[Math.min(bars.length - 1, drop.bar + 1)].end,
      confidence: Math.min(1, drop.score / 1.2),
      reason: build ? 'Bass and energy jump right after a build.' : 'Bass and overall energy jump and stay up.',
    });
    used.add(drop.bar);
    if (build) {
      for (let i = build.start; i < drop.bar; i++) used.add(i);
      events.push({
        kind: 'build', start: bars[build.start].start, end: dropStart,
        confidence: Math.min(1, 0.4 + build.rise),
        reason: `Bass held back for ${drop.bar - build.start} bars while percussion and high end rise into the drop.`,
      });
    }
  }
  for (const run of detectBreakdowns(bars, used)) {
    events.push({
      kind: 'breakdown', start: bars[run.start].start, end: bars[run.end - 1].end, confidence: 0.6,
      reason: `${run.end - run.start} bars with little percussion and bass.`,
    });
  }
  return events.sort((a, b) => a.start - b.start);
}

export function nearestBar(bars: BarFeatures[], time: number): number {
  let best = -1;
  for (let i = 0; i < bars.length; i++) if (best < 0 || Math.abs(bars[i].start - time) < Math.abs(bars[best].start - time)) best = i;
  return best;
}

export function describeSections(sections: { start: number; end: number; label: string }[], bars: BarFeatures[]): SongSection[] {
  return sections.map((section) => {
    const inside = bars.filter((b) => b.start >= section.start - 0.05 && b.end <= section.end + 0.05);
    const vocalLevels = inside.map((b) => b.stems?.vocals).filter((v): v is number => v !== undefined);
    return {
      ...section,
      character: characterOf(inside),
      energy: Number((inside.length ? mean(inside.map(barEnergy)) : 0).toFixed(2)),
      ...(vocalLevels.length ? { vocals: mean(vocalLevels) >= 0.2 } : {}),
    };
  });
}

type RawSection = { start: number; end: number; label: string };

/** How much the mix changes at the start of bar i: 2 bars after vs 2 bars before. */
function barNovelty(bars: BarFeatures[], i: number): number {
  if (i < 1 || i >= bars.length) return 0;
  const before = bars.slice(Math.max(0, i - 2), i);
  const after = bars.slice(i, i + 2);
  const keys = ['low', 'mid', 'high', 'loudness', 'flux'] as const;
  return mean(keys.map((k) => Math.abs(mean(after.map((b) => b[k])) - mean(before.map((b) => b[k])))));
}

/**
 * Tighten LinkSeg's sections to the music: every boundary lands on a downbeat, moving one bar
 * at most to where the mix changes most; and an intro or outro that swallowed a loud part is split
 * at the energy jump, handing that part to the neighbouring section.
 */
export function refineSections(sections: RawSection[], bars: BarFeatures[]): RawSection[] {
  if (sections.length === 0 || bars.length < 4) return sections;
  const starts = sections.map((s, i) => {
    if (i === 0) return s.start;
    const b = nearestBar(bars, s.start);
    let best = b;
    for (let j = Math.max(1, b - 1); j <= Math.min(bars.length - 1, b + 1); j++) {
      if (barNovelty(bars, j) > barNovelty(bars, best) * 1.5 + 0.05) best = j;
    }
    return bars[best].start;
  });
  let out: RawSection[] = [];
  sections.forEach((s, i) => {
    const start = starts[i];
    const end = i + 1 < sections.length ? starts[i + 1] : s.end;
    if (end - start > 0.5) out.push({ ...s, start, end });
    else if (out.length) out[out.length - 1].end = end;
  });
  out = splitEdge(out, bars, 'end');
  out = splitEdge(out, bars, 'start');
  return out;
}

/** Split the outro (or intro) at the biggest energy step inside it when the step is large. */
function splitEdge(sections: RawSection[], bars: BarFeatures[], edge: 'start' | 'end'): RawSection[] {
  const index = edge === 'end' ? sections.length - 1 : 0;
  const section = sections[index];
  const neighbour = sections[edge === 'end' ? index - 1 : index + 1];
  if (!section || !neighbour || section.label !== (edge === 'end' ? 'Outro' : 'Intro')) return sections;
  const inside = bars.filter((b) => b.start >= section.start - 0.05 && b.end <= section.end + 0.05);
  if (inside.length < 8) return sections;
  let bestStep = 0;
  let split = -1;
  for (let j = 4; j <= inside.length - 4; j++) {
    const before = mean(inside.slice(j - 4, j).map(barEnergy));
    const after = mean(inside.slice(j, j + 4).map(barEnergy));
    // An outro gets quieter where it really begins; an intro gets louder where it ends.
    const step = edge === 'end' ? before - after : after - before;
    if (step > bestStep) { bestStep = step; split = j; }
  }
  if (split < 0 || bestStep < 0.25) return sections;
  const at = inside[split].start;
  const copy = sections.map((s) => ({ ...s }));
  if (edge === 'end') {
    copy[index - 1].end = at;
    copy[index].start = at;
  } else {
    copy[index].end = at;
    copy[index + 1].start = at;
  }
  return copy;
}
