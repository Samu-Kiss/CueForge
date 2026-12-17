// Lines a chart's song form up with the sections found in the audio. The audio decides where
// sections start (the chart has no times); the chart decides what they are called. A dynamic
// programme assigns consecutive detected sections to each item of the sequence, preferring
// matching types (a detected "Bridge" for "Puente 1") and, where the chart writes bars, lengths
// that fit. Sequence items the audio shows no boundary for are skipped at a cost.

import type { ParsedChart } from './chartParser';

export interface SequenceItem { name: string; kind: string; repeats: number; bars?: number; keyChange?: string }
type Section = { start: number; end: number; label: string };

/** Cost of calling a detected section of type `detected` by a chart section of type `chart`. */
function mismatch(detected: string, chart: string): number {
  if (detected === chart) return 0;
  const pair = new Set([detected, chart]);
  const near = (a: string, b: string) => pair.has(a) && pair.has(b);
  if (detected === 'Silence' || detected === 'Song') return 0.3;
  if (near('Intro', 'Hook')) return 0.1; // "pegue"
  if (near('Instrumental', 'Hook') || near('Instrumental', 'Intro') || near('Instrumental', 'Outro') || near('Instrumental', 'Solo')) return 0.3;
  if (near('Pre-Chorus', 'Verse') || near('Pre-Chorus', 'Chorus') || near('Hook', 'Chorus')) return 0.4;
  // The models mix these up most (Samu, Dec 2026: instrumentals and bridges).
  if (near('Bridge', 'Instrumental') || near('Bridge', 'Breakdown') || near('Bridge', 'Verse') || near('Instrumental', 'Breakdown') || near('Intro', 'Verse')) return 0.6;
  return 1;
}

const SKIP_COST = 1.2;

/**
 * Assign sections to the sequence; returns the sections renamed (and merged where one item covers
 * several), or null when the chart does not fit what the audio shows. The chart is a hint: it never
 * moves a boundary, and a poor fit leaves the detected sections alone.
 */
export function alignToSequence<S extends Section>(sections: S[], sequence: SequenceItem[], barSeconds: number, maxCostPerSection = 0.6, downbeats: number[] = []): S[] | null {
  const n = sections.length;
  const m = sequence.length;
  if (!n || !m) return null;
  const total = sections[n - 1].end - sections[0].start;
  const groupCost = (i: number, k: number, j: number) => {
    const item = sequence[j];
    let cost = 0;
    for (let d = i; d < k; d++) cost += mismatch(sections[d].label, item.kind) * ((sections[d].end - sections[d].start) / total) * n;
    const seconds = sections[k - 1].end - sections[i].start;
    if (item.bars && barSeconds > 0) cost += 0.6 * Math.abs(Math.log2(seconds / (item.bars * item.repeats * barSeconds)));
    // Splitting one pass over several detected sections is normal for repeats, less so otherwise.
    cost += 0.15 * Math.max(0, k - i - item.repeats);
    return cost;
  };
  const INF = Number.POSITIVE_INFINITY;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF));
  const from = Array.from({ length: n + 1 }, () => new Array<[number, number] | null>(m + 1).fill(null));
  dp[0][0] = 0;
  for (let j = 0; j <= m; j++) {
    for (let i = 0; i <= n; i++) {
      if (dp[i][j] === INF || j === m) continue;
      if (dp[i][j] + SKIP_COST < dp[i][j + 1]) { dp[i][j + 1] = dp[i][j] + SKIP_COST; from[i][j + 1] = [i, j]; }
      for (let k = i + 1; k <= n; k++) {
        const cost = dp[i][j] + groupCost(i, k, j);
        if (cost < dp[k][j + 1]) { dp[k][j + 1] = cost; from[k][j + 1] = [i, j]; }
      }
    }
  }
  if (dp[n][m] === INF || dp[n][m] / Math.max(n, m) > maxCostPerSection) return null;
  const out: S[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const prev = from[i][j];
    if (!prev) break;
    const [pi, pj] = prev;
    if (pi < i) {
      const item = sequence[pj];
      const group = sections.slice(pi, i);
      // A repeated item gets one section per pass: the audio's boundaries when it shows them all,
      // otherwise equal passes on the bar lines ("Hook ×2" heard as one section).
      let pieces: S[];
      if (item.repeats > 1 && group.length >= item.repeats) pieces = group.map((s) => ({ ...s, label: item.name }));
      else if (item.repeats > 1) pieces = splitPasses(group, item, barSeconds, downbeats);
      else pieces = [{ ...group[0], end: group[group.length - 1].end, label: item.name }];
      // The chart's key change happens where its section starts.
      if (item.keyChange !== undefined) pieces[0] = { ...pieces[0], keyChange: item.keyChange };
      out.unshift(...pieces);
    }
    i = pi;
    j = pj;
  }
  return out;
}

/** Cut a span into `item.repeats` equal passes, each cut on a detected boundary or a downbeat within a bar. */
function splitPasses<S extends Section>(group: S[], item: SequenceItem, barSeconds: number, downbeats: number[]): S[] {
  const start = group[0].start;
  const end = group[group.length - 1].end;
  const whole = { ...group[0], end, label: item.name };
  const span = end - start;
  if (barSeconds <= 0) return [whole];
  const passBars = span / item.repeats / barSeconds;
  // Too short to repeat, or far from the length the chart writes: keep it whole.
  if (passBars < 2 || (item.bars && Math.abs(Math.log2(passBars / item.bars)) > 0.4)) return [whole];
  const inner = group.slice(1).map((s) => s.start);
  const cuts: number[] = [];
  for (let k = 1; k < item.repeats; k++) {
    const target = start + (span * k) / item.repeats;
    const near = (list: number[]) => list.reduce<number | null>((best, t) => (Math.abs(t - target) <= barSeconds && (best === null || Math.abs(t - target) < Math.abs(best - target)) ? t : best), null);
    cuts.push(near(inner) ?? near(downbeats) ?? target);
  }
  const edges = [start, ...cuts, end];
  const groupAt = (t: number) => group.find((s) => t >= s.start - 1e-6 && t < s.end - 1e-6) ?? group[0];
  return edges.slice(0, -1).map((a, i) => ({ ...groupAt(a), start: a, end: edges[i + 1], label: item.name }));
}

/** The chart read top to bottom, left column then right, is the song's sequence. */
export function chartSequence(chart: ParsedChart): SequenceItem[] {
  return chart.sections.map((s) => ({ name: s.label, kind: s.kind, repeats: s.repeats, bars: s.bars, ...(s.keyChange !== undefined ? { keyChange: s.keyChange } : {}) }));
}
