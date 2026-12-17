// Hand corrections to a chart that CueForge read from a PDF, and checks for a chart from a saved project.
import type { ChartSection, ParsedChart } from './chartParser';

/** The section types the chart reader gives, in song order. */
export const CHART_SECTION_KINDS = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Instrumental', 'Hook', 'Breakdown', 'Build', 'Drop', 'Outro'] as const;

/** A new section the user adds by hand. */
export function blankSection(kind = 'Verse'): ChartSection {
  return { name: kind, label: kind, kind, repeats: 1, chords: 0, lyrics: [], reference: false };
}

const text = (value: unknown, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const whole = (value: unknown, min: number, max: number) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};

/** A chart from a saved project, or undefined when it is not one. */
export function sanitizeChart(value: unknown): ParsedChart | undefined {
  if (!value || typeof value !== 'object' || !Array.isArray((value as ParsedChart).sections)) return undefined;
  const raw = value as Record<string, unknown> & { sections: unknown[] };
  const sections: ChartSection[] = raw.sections.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const s = item as Record<string, unknown>;
    const label = text(s.label) || text(s.name);
    if (!label) return [];
    const bars = whole(s.bars, 1, 256);
    const keyChange = typeof s.keyChange === 'string' ? text(s.keyChange, 8) : undefined;
    return [{
      name: text(s.name) || label, label, kind: text(s.kind, 20) || 'Verse',
      repeats: whole(s.repeats, 1, 16) ?? 1, chords: whole(s.chords, 0, 10000) ?? 0,
      lyrics: Array.isArray(s.lyrics) ? s.lyrics.filter((l): l is string => typeof l === 'string').slice(0, 200) : [],
      reference: s.reference === true,
      ...(bars !== undefined ? { bars } : {}),
      ...(keyChange !== undefined ? { keyChange } : {}),
    }];
  });
  if (!sections.length) return undefined;
  const bpm = whole(raw.bpm, 20, 300);
  const beatsPerBar = whole(raw.beatsPerBar, 1, 16);
  return {
    sections,
    ...(text(raw.title, 120) ? { title: text(raw.title, 120) } : {}),
    ...(text(raw.key, 12) ? { key: text(raw.key, 12) } : {}),
    ...(bpm !== undefined ? { bpm } : {}),
    ...(beatsPerBar !== undefined ? { beatsPerBar } : {}),
  };
}
