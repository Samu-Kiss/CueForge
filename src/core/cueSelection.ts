import type { Marker } from '../types/cueforge';

export type ClickMode = 'only' | 'toggle' | 'range' | 'add-range';

/** The click's mode from its modifier keys: Ctrl/Cmd toggles, Shift selects a range. */
export function clickMode(e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): ClickMode {
  const mod = e.ctrlKey || e.metaKey;
  if (e.shiftKey) return mod ? 'add-range' : 'range';
  return mod ? 'toggle' : 'only';
}

/**
 * Selection after clicking a cue, as in a DAW. `anchor` is the last cue clicked (the focused one);
 * when nothing is selected yet, a toggle keeps the anchor so "click one, Ctrl+click another" gives two.
 */
export function selectionAfterClick(
  markers: readonly Marker[], selected: ReadonlySet<string>, anchor: string | null, id: string, mode: ClickMode
): Set<string> {
  if (mode === 'only') return new Set([id]);
  if (mode === 'toggle') {
    const next = new Set(selected.size ? selected : anchor && anchor !== id ? [anchor] : []);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }
  const from = markers.find((m) => m.id === (anchor ?? id)) ?? markers.find((m) => m.id === id);
  const to = markers.find((m) => m.id === id);
  if (!from || !to) return new Set(selected);
  const lo = Math.min(from.timestampSeconds, to.timestampSeconds);
  const hi = Math.max(from.timestampSeconds, to.timestampSeconds);
  const range = markers.filter((m) => m.timestampSeconds >= lo - 1e-6 && m.timestampSeconds <= hi + 1e-6).map((m) => m.id);
  return new Set(mode === 'add-range' ? [...selected, ...range] : range);
}

/** Cues between two times (a marquee), added to `base` when given. */
export function selectionInRange(markers: readonly Marker[], a: number, b: number, base: ReadonlySet<string> = new Set()): Set<string> {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const next = new Set(base);
  for (const m of markers) if (m.timestampSeconds >= lo && m.timestampSeconds <= hi) next.add(m.id);
  return next;
}
