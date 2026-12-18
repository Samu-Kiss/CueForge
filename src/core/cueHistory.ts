import type { Marker } from '../types/cueforge';

export function isSectionCue(m: Marker) {
  return m.origin === 'analysis' && m.category === 'Structure' && !!m.notes?.includes('Section from the song analysis.');
}

export function cueHistory(input: Marker[]) {
  const seen = new Set<string>();
  const current = input.filter(m => {
    if (!isSectionCue(m)) return true;
    const key = JSON.stringify([m.timestampSeconds, m.label, m.fadeInSeconds, m.delaySeconds, m.exportEnabled, m.notes]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { current, past: current.length === input.length ? [] : [input], future: [] as Marker[][], gesture: undefined as string | undefined };
}

type History = ReturnType<typeof cueHistory>;
/**
 * One edit, one undo step. Edits that share a `gesture` key in a row (every frame of one drag)
 * collapse into the first one's step, so a single Ctrl+Z puts the cues back where the drag began.
 */
export function editCues(h: History, update: Marker[] | ((prev: Marker[]) => Marker[]), gesture?: string): History {
  const current = typeof update === 'function' ? update(h.current) : update;
  if (current.length === h.current.length && current.every((m, i) => m === h.current[i])) return h;
  if (gesture && h.gesture === gesture) return { current, past: h.past, future: [], gesture };
  return { current, past: [...h.past.slice(-99), h.current], future: [], gesture };
}

export function stepCues(h: History, redo: boolean): History {
  const from = redo ? h.future : h.past;
  if (!from.length) return h;
  const current = from[from.length - 1];
  return redo
    ? { current, past: [...h.past, h.current], future: from.slice(0, -1), gesture: undefined }
    : { current, past: from.slice(0, -1), future: [...h.future, h.current], gesture: undefined };
}

// Older saves kept the automatically generated section cues but not the structure lane.
export function sectionsFromCues(markers: Marker[], duration: number) {
  const cues = markers.filter(m => m.origin === 'analysis' && m.notes?.includes('Section from the song analysis.'))
    .sort((a,b)=>a.timestampSeconds-b.timestampSeconds);
  return cues.flatMap((m,i) => {
    const start = m.timestampSeconds;
    const limit = cues[i+1]?.timestampSeconds ?? duration;
    const recorded = Number(m.notes?.match(/until ([0-9.]+) s\. Section from the song analysis/)?.[1]);
    const end = recorded > start && recorded < limit-0.1 ? recorded : limit;
    return end > start ? [{start,end,label:m.label.split(' \u00b7 ')[0]}] : [];
  });
}
