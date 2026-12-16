/** A stretch of the song with a name (Intro, Verse...), as shown in the Structure lane. */
export interface SongSection { start: number; end: number; label: string }

/** Section colours: saturated, distinct from one another, and never the UI accent. Cues take the colour of their section. */
export const SECTION_COLORS: Record<string, string> = {
  Intro: '#3d7bff', Verse: '#22c39a', 'Pre-Chorus': '#8bd450', Chorus: '#ff4f7b', Hook: '#ff7fae',
  Bridge: '#8f7bff', Build: '#e9d23a', Drop: '#ff7a1a', Breakdown: '#b06bff',
  Instrumental: '#2bb3a0', Solo: '#f06aa8', Outro: '#5b6fd6', Silence: '#3a3f46',
};

/** The named section a moment falls in (Silence does not count), if any. */
export function sectionAt(sections: readonly SongSection[], seconds: number): SongSection | undefined {
  return sections.find((s) => s.label !== 'Silence' && seconds >= s.start - 1e-6 && seconds < s.end - 1e-6);
}

/** The colour a section is drawn with ("Verse 2" like "Verse"); unknown names get a neutral slate. */
export const sectionColor = (label: string) => SECTION_COLORS[label] ?? SECTION_COLORS[label.replace(/\s+\d+$/, '')] ?? '#7b8794';
