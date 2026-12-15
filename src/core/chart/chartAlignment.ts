// Lines a chart's song form up with the sections found in the audio. The audio decides where
// sections start (the chart has no times); the chart decides what they are called. A dynamic
// programme assigns consecutive detected sections to each item of the sequence, preferring
// matching types (a detected "Bridge" for "Puente 1") and, where the chart writes bars, lengths
// that fit. Sequence items the audio shows no boundary for are skipped at a cost.

import type { ParsedChart } from './chartParser';

export interface SequenceItem { name: string; kind: string; repeats: number; bars?: number }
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
export function alignToSequence<S extends Section>(sections: S[], sequence: SequenceItem[], barSeconds: number, maxCostPerSection = 0.6): S[] | null {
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
      // A repeated item keeps one section per pass when the audio shows the passes.
      if (item.repeats > 1 && group.length > 1) out.unshift(...group.map((s) => ({ ...s, label: item.name })));
      else out.unshift({ ...group[0], end: group[group.length - 1].end, label: item.name });
    }
    i = pi;
    j = pj;
  }
  return out;
}

/** The chart read top to bottom, left column then right, is the song's sequence. */
export function chartSequence(chart: ParsedChart): SequenceItem[] {
  return chart.sections.map((s) => ({ name: s.label, kind: s.kind, repeats: s.repeats, bars: s.bars }));
}
