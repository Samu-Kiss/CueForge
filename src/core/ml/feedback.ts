// CueForge learns which suggestions this user wants: each one confirmed or dismissed counts for its
// kind, and kinds the user keeps dismissing stop being suggested. Kept in this browser only.
import type { TransientCandidate } from '../multiBandAnalysis';

const STORAGE_KEY = 'cueforge.feedback.v1';
export type Verdict = 'accepted' | 'dismissed';
export type FeedbackStats = Record<string, { yes: number; no: number }>;

/** What kind of suggestion this is, for learning; null for section cues and non-model suggestions. */
export function feedbackKey(candidate: Pick<TransientCandidate, 'id' | 'suggestedLabel'>): string | null {
  const parts = candidate.id.split(':');
  if (parts[0] !== 'ml' || parts[1] === 'section') return null;
  const root = candidate.suggestedLabel.replace(/ \(suggested\)$/, '').split(' · ')[0];
  if (parts[1] === 'moment') {
    const kind = parts[2];
    // Which part comes in matters ("Vocals in" may be wanted, "Melody in" not).
    return kind === 'entry' || kind === 'pattern' ? `${kind}|${root}` : kind;
  }
  return parts[1]; // drop, build, breakdown from the energy analysis
}

/** The name to show for a kind. */
export function feedbackName(key: string): string {
  const [kind, label] = key.split('|');
  if (label) return label;
  return ({ 'double-time': 'Double time', 'half-time': 'Half time', 'key-change': 'Key change', stop: 'Stops', return: 'Back in', fill: 'Fills', crash: 'Crashes', roll: 'Rolls', drop: 'Drops', build: 'Builds', breakdown: 'Breakdowns' } as Record<string, string>)[kind] ?? kind;
}

export function readFeedback(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): FeedbackStats {
  try {
    const raw = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

export function recordFeedback(candidates: Pick<TransientCandidate, 'id' | 'suggestedLabel'>[], verdict: Verdict,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): FeedbackStats {
  const stats = readFeedback(storage);
  for (const c of candidates) {
    const key = feedbackKey(c);
    if (!key) continue;
    const entry = stats[key] ?? { yes: 0, no: 0 };
    if (verdict === 'accepted') entry.yes++; else entry.no++;
    stats[key] = entry;
  }
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(stats)); } catch { /* private mode: learn for this session only */ }
  return stats;
}

export function clearFeedback(storage: Pick<Storage, 'removeItem'> | undefined = globalThis.localStorage) {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* nothing saved */ }
}

/** A kind is muted once it was dismissed at least 3 times and kept less than a quarter of the time. */
export function isMuted(entry: { yes: number; no: number } | undefined): boolean {
  return !!entry && entry.no >= 3 && entry.yes / (entry.yes + entry.no) < 0.25;
}

/** Suggestions the user still wants, and how many of each muted kind were held back. */
export function applyFeedback<C extends Pick<TransientCandidate, 'id' | 'suggestedLabel'>>(candidates: C[], stats: FeedbackStats): { kept: C[]; hidden: { key: string; name: string; count: number }[] } {
  const hidden = new Map<string, number>();
  const kept = candidates.filter((c) => {
    const key = feedbackKey(c);
    if (!key || !isMuted(stats[key])) return true;
    hidden.set(key, (hidden.get(key) ?? 0) + 1);
    return false;
  });
  return { kept, hidden: [...hidden].map(([key, count]) => ({ key, name: feedbackName(key), count })) };
}
