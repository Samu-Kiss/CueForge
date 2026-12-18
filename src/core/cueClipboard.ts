import type { Marker } from '../types/cueforge';

/** Cues copied with Ctrl+C, kept with their times relative to the first one. */
export interface CueClip {
  cues: Marker[];
}

export function copyCues(markers: readonly Marker[], ids: ReadonlySet<string>): CueClip | null {
  const cues = markers.filter((m) => ids.has(m.id)).sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  return cues.length ? { cues: cues.map((m) => ({ ...m })) } : null;
}

/** A name not used by any other cue: grandMA3 finds timecode targets by cue name. */
export function uniqueCueName(label: string, taken: Set<string>): string {
  const key = (s: string) => s.trim().toLowerCase();
  if (!taken.has(key(label))) return label;
  const base = label.replace(/\s+\d+$/, '');
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(key(candidate))) return candidate;
  }
}

/**
 * New cues from a clip with the first one at `atSeconds` and the rest at the same distances.
 * They get new ids and names no other cue uses; everything else (category, timing, notes,
 * analysis name) is kept. Cues that would fall past the end of the song are dropped.
 */
export function pasteCues(clip: CueClip, atSeconds: number, existing: readonly Marker[], durationSeconds: number): Marker[] {
  if (!clip.cues.length) return [];
  const first = clip.cues[0].timestampSeconds;
  const taken = new Set(existing.map((m) => m.label.trim().toLowerCase()));
  const stamp = Date.now().toString(36);
  const out: Marker[] = [];
  clip.cues.forEach((cue, i) => {
    const time = Number((atSeconds + cue.timestampSeconds - first).toFixed(3));
    if (time < 0 || time > durationSeconds) return;
    const label = uniqueCueName(cue.label, taken);
    taken.add(label.trim().toLowerCase());
    out.push({ ...cue, id: `m-paste-${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`, label, timestampSeconds: time, confirmed: true });
  });
  return out;
}
