// Reads a chord chart (Planning Center PDF export and similar) into its song form:
// title, key, tempo, meter, and the sections with how often they repeat and, when the chart
// writes bars out ("| C | G |"), how many bars they last.
//
// Works on positioned text, so the PDF reader stays separate and tests need no PDF engine.

export interface ChartTextItem { str: string; x: number; y: number }

export interface ChartSection {
  /** As written, tidied: "Verso 1", "Puente pegue". */
  name: string;
  /** English name for CueForge: "Verse 1", "Hook". */
  label: string;
  /** CueForge section type: Intro, Verse, Pre-Chorus, Chorus, Bridge, Instrumental, Hook, Outro, ... */
  kind: string;
  /** "(2 Veces)", "x2", "2x" ... 1 when not written. */
  repeats: number;
  /** Bars of one pass, when the chart writes bar lines. */
  bars?: number;
  /** Chords in one pass; a rough length hint for sections with lyrics. */
  chords: number;
  lyrics: string[];
  /** A heading with no content repeats an earlier section of the same name ("CORO" at the end). */
  reference: boolean;
}

export interface ParsedChart {
  title?: string;
  key?: string;
  bpm?: number;
  beatsPerBar?: number;
  /** In reading order (left column, then right). Not necessarily the order the song is played in. */
  sections: ChartSection[];
}

// Spanish and English section words, most specific first.
const KINDS: [RegExp, string][] = [
  [/^(pre[\s-]?coro|pre[\s-]?chorus|pre)\b/i, 'Pre-Chorus'],
  [/^(post[\s-]?coro|post[\s-]?chorus)\b/i, 'Chorus'],
  // "Pegue" (a hook riff) often plays the role of the intro; before "puente" so "Puente pegue" is one.
  [/\bpegue\b/i, 'Hook'],
  [/^(intro|introducci[oó]n)\b/i, 'Intro'],
  [/^(verso|verse|estrofa)\b/i, 'Verse'],
  [/^(coro|chorus|refr[aá]n|refrain)\b/i, 'Chorus'],
  [/^(puente|bridge)\b/i, 'Bridge'],
  [/^(instrumental|interludio|interlude|solo|turnaround|turn)\b/i, 'Instrumental'],
  [/^(frase|riff|hook|gancho|tag|vamp)\b/i, 'Hook'],
  [/^(break|breakdown|ca[ií]da)\b/i, 'Breakdown'],
  [/^(build|subida)\b/i, 'Build'],
  [/^(drop)\b/i, 'Drop'],
  [/^(final|outro|ending|coda|cierre|fin)\b/i, 'Outro'],
];

const CHORD = /^[A-G](#|b|♯|♭)?(m|min|maj|M|dim|aug|sus|add|º|°|\+|-)?[0-9]*(sus[24]?|add[0-9]+|maj[0-9]*|[b#][0-9]+)*(\([^)]*\))?(\/[A-G](#|b|♯|♭)?)?$/;
const REPEAT_PATTERNS = [
  /\(?\s*(\d+)\s*(?:veces|vez|times|time)\s*\)?/i,
  /\(?\s*[x×]\s*(\d+)\s*\)?/i,
  /\(?\s*(\d+)\s*[x×]\s*\)?/i,
];

/** Planning Center PDFs encode spaces as dots in some fonts: "VERSO.1", "No.importa.qué". */
export function tidy(text: string): string {
  return text.replace(/\.(?=\S)|(?<=\S)\./g, ' ').replace(/\.+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function sectionKind(heading: string): string | null {
  const text = tidy(heading);
  for (const [pattern, kind] of KINDS) if (pattern.test(text)) return kind;
  return null;
}

export function parseRepeats(text: string): { rest: string; repeats: number } {
  for (const pattern of REPEAT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const repeats = Number(match[1]);
      if (repeats >= 1 && repeats <= 16) return { rest: text.replace(match[0], ' ').replace(/\s+/g, ' ').trim(), repeats };
    }
  }
  return { rest: text, repeats: 1 };
}

const isChordToken = (token: string) => CHORD.test(token) || token === '%' || token === '/' || token === '-';
export function isChordLine(text: string): boolean {
  const tokens = text.replace(/\|/g, ' ').split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every(isChordToken) && tokens.some((t) => CHORD.test(t));
}

function isHeading(text: string): boolean {
  if (!text || text.startsWith('|') || isChordLine(text)) return false;
  const { rest } = parseRepeats(text);
  if (sectionKind(rest)) return rest.split(' ').length <= 5;
  // Unknown words, written like a heading: short and all capitals.
  const letters = rest.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  return letters.length >= 3 && letters === letters.toUpperCase() && rest.split(' ').length <= 4;
}

function titleCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** "| C | C | G |" -> 3 bars. */
function barsInLine(text: string): number {
  return text.split('|').slice(1, -1).filter((cell) => cell.trim()).length || text.split('|').filter((c) => c.trim()).length;
}

const HEADER = /^(.*?)\s*\[\s*([A-G][#b]?m?)\s*,\s*([\d.]+)\s*bpm\s*,\s*(\d+)\s*\/\s*(\d+)\s*\]/i;

/** Group positioned text into lines, reading the left column before the right one. */
export function chartLines(items: ChartTextItem[], pageWidth: number): { text: string; column: number; y: number }[] {
  const half = pageWidth / 2;
  const rows = new Map<string, ChartTextItem[]>();
  for (const item of items) {
    if (!item.str) continue;
    const column = item.x < half - 10 ? 0 : 1;
    const key = `${column}:${Math.round(item.y)}`;
    const row = rows.get(key) ?? [];
    row.push(item);
    rows.set(key, row);
  }
  return [...rows.entries()]
    .map(([key, row]) => {
      row.sort((a, b) => a.x - b.x);
      return { column: Number(key.split(':')[0]), y: Math.round(row[0].y), text: tidy(row.map((r) => r.str).join('')) };
    })
    .filter((line) => line.text)
    .sort((a, b) => a.column - b.column || b.y - a.y);
}

export function parseChartPages(pages: { items: ChartTextItem[]; width: number }[]): ParsedChart {
  const chart: ParsedChart = { sections: [] };
  let current: ChartSection | null = null;
  for (const [pageIndex, page] of pages.entries()) {
    // Lines that span the page (the title) come out in the left column; find the header first.
    const lines = chartLines(page.items, page.width);
    for (const line of lines) {
      const text = line.text;
      if (pageIndex === 0 && !chart.title) {
        const header = text.match(HEADER);
        if (header) {
          chart.title = header[1].trim() || undefined;
          chart.key = header[2];
          chart.bpm = Number(header[3]);
          chart.beatsPerBar = Number(header[4]);
          continue;
        }
      }
      if (/^\[.*\]/.test(text) || /^\d+$/.test(text)) continue; // album line, page number
      if (isHeading(text)) {
        const { rest, repeats } = parseRepeats(text);
        current = { name: titleCase(rest), label: '', kind: sectionKind(rest) ?? 'Section', repeats, chords: 0, lyrics: [], reference: false };
        chart.sections.push(current);
        continue;
      }
      if (!current) continue;
      if (text.includes('|')) {
        current.bars = (current.bars ?? 0) + barsInLine(text);
        current.chords += text.replace(/\|/g, ' ').split(' ').filter((t) => CHORD.test(t)).length;
      } else if (isChordLine(text)) {
        current.chords += text.split(' ').filter((t) => CHORD.test(t)).length;
      } else {
        current.lyrics.push(text);
      }
    }
  }
  for (const [index, section] of chart.sections.entries()) {
    section.reference = section.chords === 0 && section.lyrics.length === 0 && section.bars === undefined;
    const earlier = section.reference ? chart.sections.slice(0, index).find((s) => !s.reference && s.name === section.name) : undefined;
    if (earlier) {
      section.bars ??= earlier.bars;
      if (section.repeats === 1) section.repeats = earlier.repeats;
    }
  }
  nameInEnglish(chart.sections);
  return chart;
}

/** "Verso 1" -> "Verse 1", "Coro" -> "Chorus"; different chart sections of one type stay apart ("Hook", "Hook 2"). */
function nameInEnglish(sections: ChartSection[]) {
  const byName = new Map<string, string>();
  const used = new Map<string, number>();
  for (const section of sections) {
    const known = byName.get(section.name);
    if (known) { section.label = known; continue; }
    const number = section.name.match(/\b(\d+)\b/)?.[1];
    const base = section.kind === 'Section' ? section.name : section.kind;
    let label = number ? `${base} ${number}` : base;
    const count = (used.get(label) ?? 0) + 1;
    used.set(label, count);
    if (count > 1) label = `${label} ${count}`;
    byName.set(section.name, label);
    section.label = label;
  }
}
