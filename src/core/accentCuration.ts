// Turns raw onset detections (from the full mix and every stem, in several bands) into a short
// list of accents worth a lighting cue: one suggestion per hit, only hits that stand out from
// their surroundings, and a density that follows the sensitivity slider.

import type { TransientCandidate } from './multiBandAnalysis';

/** Detections closer than this are the same hit seen by different stems or bands. */
const SAME_HIT_SECONDS = 0.08;
/** Accents are compared with the hits within this many seconds on each side. */
const CONTEXT_SECONDS = 4;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

interface Hit { first: TransientCandidate; strongest: TransientCandidate; sources: Set<string>; energy: number }

function groupHits(candidates: TransientCandidate[]): Hit[] {
  const sorted = [...candidates].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const hits: Hit[] = [];
  for (const c of sorted) {
    const last = hits[hits.length - 1];
    const source = c.sourceStemName ?? (c.band === 'full' ? 'Mix' : `${c.band} band`);
    if (last && c.timestampSeconds - last.first.timestampSeconds < SAME_HIT_SECONDS) {
      last.sources.add(source);
      if (c.energyScore > last.strongest.energyScore) last.strongest = c;
      last.energy = Math.max(last.energy, c.energyScore);
    } else {
      hits.push({ first: c, strongest: c, sources: new Set([source]), energy: c.energyScore });
    }
  }
  return hits;
}

/** Seconds between suggestions: 16 s at sensitivity 0, 8 s at 0.25, 4 s at 0.5, 1 s at 1. */
export const secondsPerAccent = (level: number) => 16 * Math.pow(1 / 16, clamp01(level));

/** Distance (s) from t to the nearest beat or half beat of the grid. */
function offGrid(t: number, beats: number[]): number {
  if (beats.length < 2) return 0;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (beats[mid] < t) lo = mid + 1; else hi = mid; }
  const after = beats[lo];
  const before = beats[Math.max(0, lo - 1)];
  const half = (before + after) / 2;
  return Math.min(Math.abs(t - before), Math.abs(t - after), Math.abs(t - half));
}

/**
 * Where stems come in (vocals, pads): only clear entries, at most one per stem every few bars,
 * and no more than a third of the accent budget.
 */
function curateEntries(entries: TransientCandidate[], level: number, budget: number): TransientCandidate[] {
  const minStrength = 0.2 + (1 - level) * 0.35;
  const gap = 14 - 10 * level; // per stem: 14 s at 0, 4 s at 1
  const chosen: TransientCandidate[] = [];
  for (const entry of [...entries].sort((a, b) => b.energyScore - a.energyScore)) {
    if (chosen.length >= Math.max(2, Math.round(budget / 3))) break;
    if (entry.energyScore < minStrength) continue;
    const stem = entry.sourceStemId ?? '';
    if (chosen.some((c) => (c.sourceStemId ?? '') === stem && Math.abs(c.timestampSeconds - entry.timestampSeconds) < gap)) continue;
    chosen.push(entry);
  }
  return chosen;
}

/**
 * Merge duplicate detections of one hit, keep the hits that stand out, and cap how many there are.
 * Sensitivity 0..1: a 4-minute song gets about 25 suggestions at 0.2, 60 at 0.5 and 240 at 1.
 * With a beat grid, hits on the beat (or the half beat) win over hits between beats.
 */
export function curateAccents(candidates: TransientCandidate[], durationSeconds: number, sensitivity = 0.5, beats: number[] = []): TransientCandidate[] {
  const level = clamp01(sensitivity);
  const budget = Math.max(6, Math.round(Math.max(1, durationSeconds) / secondsPerAccent(level)));
  const hits = groupHits(candidates.filter((c) => (c.eventKind ?? 'attack') === 'attack'));
  const entries = curateEntries(candidates.filter((c) => c.eventKind === 'entry'), level, budget);
  if (!hits.length) return entries.sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const hitBudget = Math.max(4, budget - entries.length);

  // A hit counts as an accent when it is louder than the hits around it, and when several stems hit together.
  const scored = hits.map((hit, i) => {
    const t = hit.first.timestampSeconds;
    const around: number[] = [];
    for (let j = i - 1; j >= 0 && t - hits[j].first.timestampSeconds <= CONTEXT_SECONDS; j--) around.push(hits[j].energy);
    for (let j = i + 1; j < hits.length && hits[j].first.timestampSeconds - t <= CONTEXT_SECONDS; j++) around.push(hits[j].energy);
    const local = median(around) || hit.energy;
    const contrast = clamp01((hit.energy / Math.max(local, 1e-4)) / 2);
    const together = clamp01((hit.sources.size - 1) / 3);
    // Off the grid by more than ~50 ms: likely a flam, a fill note or a mis-detection.
    const onGrid = beats.length < 2 ? 1 : offGrid(t, beats) <= 0.05 ? 1 : 0.6;
    const salience = clamp01((0.5 * hit.energy + 0.35 * contrast + 0.15 * together) * onGrid);
    return { hit, salience };
  });

  const minStrength = 0.15 + (1 - level) * 0.35;
  const spacing = 0.12 + (1 - level) * 0.9;

  const chosen: typeof scored = [];
  for (const s of [...scored].sort((a, b) => b.salience - a.salience)) {
    if (chosen.length >= hitBudget) break;
    if (s.hit.energy < minStrength) continue;
    const t = s.hit.first.timestampSeconds;
    if (chosen.some((c) => Math.abs(c.hit.first.timestampSeconds - t) < spacing)) continue;
    chosen.push(s);
  }

  const accents = chosen.map(({ hit, salience }) => {
    const sources = [...hit.sources];
    const base = hit.strongest;
    return {
      ...base,
      // The earliest detection is the attack; the strongest names the source.
      timestampSeconds: hit.first.timestampSeconds,
      energyScore: Number(salience.toFixed(2)),
      suggestedLabel: sources.length > 1 ? `${sources.slice(0, 2).join(' + ')}${sources.length > 2 ? ' +' : ''} hit` : base.suggestedLabel,
      explanation: `${sources.length > 1 ? `Heard on ${sources.join(', ')}. ` : ''}Louder than the hits around it (strength ${Math.round(hit.energy * 100)}%).`,
    };
  });
  return [...accents, ...entries].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
}
