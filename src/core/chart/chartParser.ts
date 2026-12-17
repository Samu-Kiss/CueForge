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
  /** The chart announces a key change where this section starts: the new key ("D"), or "" when it does not say. */
  keyChange?: string;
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
  [/^(intro|introducci[oó]n|ambiente|ambient|pad)\b/i, 'Intro'],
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

// "Cambio de tono", "Modulación a D", "Sube 1/2 tono", "Key change", "Key: D", "Tono: Bb", "Modulate up".
const KEY_CHANGE = /\b(cambio\s+de\s+(tono|tonalidad)|modula(ci[oó]n|r|te|tion)?|key\s*change|new\s+key|nuevo\s+tono|nueva\s+tonalidad|transp(osici[oó]n|ose)|(sube|subir|baja|bajar)\b.*\b(tono|semitono|medio)|(up|down)\s+(a\s+)?(half|whole)?\s*step|key|tono|tonalidad)\b/i;
const NEW_KEY = /(?:\b(?:a|to|en|in|key|tono|tonalidad)\s*:?\s*|→\s*|->\s*|:\s*)([A-G](?:#|b|♯|♭)?m?)(?![A-Za-z#♯♭])/;

/** A line that announces a key change rather than a section; null when it is something else. */
export function keyChangeLine(text: string): { to: string } | null {
  const clean = tidy(text).replace(/[()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || isChordLine(clean)) return null;
  if (!KEY_CHANGE.test(clean) && !/^(→|->)\s*[A-G]/.test(clean)) return null;
  // A section heading that mentions the change ("CORO FINAL (sube tono)") is handled by its heading.
  const words = clean.split(' ');
  if (words.length > 8) return null;
  // Words before the key in any case ("KEY F#", "Tono: Bb"); the key itself stays as written.
  const words2 = clean.replace(/\b(key|tono|tonalidad|to|a|en|in)\b/gi, (w) => w.toLowerCase());
  const to = words2.match(NEW_KEY)?.[1]?.replace('♯', '#').replace('♭', 'b') ?? '';
  return { to };
}

/** Planning Center PDFs encode spaces as dots in some fonts: "VERSO.1", "No.importa.qué". */
export function tidy(text: string): string {
  return text.replace(/\.(?=\S)|(?<=\S)\./g, ' ').replace(/\.+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function sectionKind(heading: string): string | null {
  const text = tidy(heading);
  for (const [pattern, kind] of KINDS) if (pattern.test(text)) return kind;
  return null;
}

/** "AMBIENTE (3 compases)", "Intro (4 bars)": the bars a heading writes out, and the heading without them. */
export function parseBarCount(text: string): { rest: string; bars?: number } {
  const match = text.match(/\(?\s*(\d+)\s*(?:compases|comp[aá]s|bars?|measures?)\s*\)?/i);
  if (!match) return { rest: text };
  return { rest: text.replace(match[0], ' ').replace(/\s+/g, ' ').trim(), bars: Number(match[1]) };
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
  const { rest } = parseRepeats(parseBarCount(text).rest);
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

// "Goliat [C, 140 bpm, 4/4]"; a song that changes key writes both: "Grande Eres [Ab-Gb, 130 bpm, 4/4]".
const HEADER = /^(.*?)\s*\[\s*([A-G][#b]?m?(?:\s*[-/]\s*[A-G][#b]?m?)*)\s*,\s*([\d.]+)\s*bpm\s*,\s*(\d+)\s*\/\s*(\d+)\s*\]/i;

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
  let pendingKeyChange: string | undefined;
  let headingBars = false;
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
      // "CORO FINAL (Sube 1/2 tono)": a section whose heading also announces the change.
      const inHeading = text.match(/^(.*?)\s*[([]\s*([^)\]]*)\s*[)\]]\s*$/);
      const headingChange = inHeading && isHeading(inHeading[1]) && sectionKind(parseRepeats(inHeading[1]).rest) ? keyChangeLine(inHeading[2]) : null;
      const announced = headingChange ? null : keyChangeLine(text);
      if (announced && !(sectionKind(parseRepeats(text).rest) && !/^(key|tono|tonalidad)\b/i.test(tidy(text)))) {
        // Applies to the next section the chart lists.
        pendingKeyChange = announced.to;
        continue;
      }
      if (headingChange || isHeading(text)) {
        const written = parseBarCount(headingChange ? inHeading![1] : text);
        const { rest, repeats } = parseRepeats(written.rest);
        current = { name: titleCase(rest), label: '', kind: sectionKind(rest) ?? 'Section', repeats, chords: 0, lyrics: [], reference: false };
        if (written.bars) current.bars = written.bars;
        headingBars = Boolean(written.bars);
        const change = headingChange ? headingChange.to : pendingKeyChange;
        if (change !== undefined) current.keyChange = change;
        pendingKeyChange = undefined;
        chart.sections.push(current);
        continue;
      }
      if (!current) continue;
      if (text.includes('|')) {
        // Bars written in the heading win over counting the bar lines.
        if (!headingBars) current.bars = (current.bars ?? 0) + barsInLine(text);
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
    const earlier = section.reference ? chart.sections.slice(0, index).find((s) => !s.reference && s.name.toLowerCase().replace(/[\s-]+/g, '') === section.name.toLowerCase().replace(/[\s-]+/g, '')) : undefined;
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
  const norm = (name: string) => name.toLowerCase().replace(/[\s-]+/g, '');
  for (const section of sections) {
    const known = byName.get(norm(section.name));
    if (known) { section.label = known; continue; }
    const number = section.name.match(/\b(\d+)\b/)?.[1];
    // A pad or ambience before the intro keeps its own name, so the intro stays "Intro".
    const base = section.kind === 'Section' ? section.name : /^(ambiente|ambient|pad)\b/i.test(section.name) ? 'Ambient' : section.kind;
    let label = number ? `${base} ${number}` : base;
    const count = (used.get(label) ?? 0) + 1;
    used.set(label, count);
    if (count > 1) label = `${label} ${count}`;
    byName.set(norm(section.name), label);
    section.label = label;
  }
}
