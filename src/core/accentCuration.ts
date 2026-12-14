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

/**
 * Merge duplicate detections of one hit, keep the hits that stand out, and cap how many there are.
 * Sensitivity 0..1: at 0.5 a 4-minute song gets roughly 100 suggestions; at 1, about four times that.
 */
export function curateAccents(candidates: TransientCandidate[], durationSeconds: number, sensitivity = 0.5): TransientCandidate[] {
  const level = clamp01(sensitivity);
  const hits = groupHits(candidates.filter((c) => (c.eventKind ?? 'attack') === 'attack'));
  const entries = candidates.filter((c) => c.eventKind === 'entry');
  if (!hits.length) return entries;

  // A hit counts as an accent when it is louder than the hits around it, and when several stems hit together.
  const scored = hits.map((hit, i) => {
    const t = hit.first.timestampSeconds;
    const around: number[] = [];
    for (let j = i - 1; j >= 0 && t - hits[j].first.timestampSeconds <= CONTEXT_SECONDS; j--) around.push(hits[j].energy);
    for (let j = i + 1; j < hits.length && hits[j].first.timestampSeconds - t <= CONTEXT_SECONDS; j++) around.push(hits[j].energy);
    const local = median(around) || hit.energy;
    const contrast = clamp01((hit.energy / Math.max(local, 1e-4)) / 2);
    const together = clamp01((hit.sources.size - 1) / 3);
    const salience = clamp01(0.5 * hit.energy + 0.35 * contrast + 0.15 * together);
    return { hit, salience };
  });

  const minStrength = 0.15 + (1 - level) * 0.25;
  const spacing = 0.12 + (1 - level) * 0.4;
  const secondsPerHit = 4 - level * 3.4; // 4 s at 0, 2.3 s at 0.5, 0.6 s at 1
  const budget = Math.max(8, Math.round(Math.max(1, durationSeconds) / secondsPerHit));

  const chosen: typeof scored = [];
  for (const s of [...scored].sort((a, b) => b.salience - a.salience)) {
    if (chosen.length >= budget) break;
    if (s.hit.energy < minStrength) continue;
    const t = s.hit.first.timestampSeconds;
    if (chosen.some((c) => Math.abs(c.hit.first.timestampSeconds - t) < spacing)) continue;
    chosen.push(s);
  }

  const accents = chosen.map(({ hit, salience }) => {
    const sources = [...hit.sources];
    const base = hit.strongest;
    const together = sources.length > 1 ? ` · ${sources.join(' + ')}` : '';
    return {
      ...base,
      // The earliest detection is the attack; the strongest names the source.
      timestampSeconds: hit.first.timestampSeconds,
      energyScore: Number(salience.toFixed(2)),
      suggestedLabel: sources.length > 1 ? `Hit${together}` : base.suggestedLabel,
      explanation: `${sources.length > 1 ? `Heard on ${sources.join(', ')}. ` : ''}Louder than the hits around it (strength ${Math.round(hit.energy * 100)}%).`,
    };
  });
  return [...accents, ...entries].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
}
