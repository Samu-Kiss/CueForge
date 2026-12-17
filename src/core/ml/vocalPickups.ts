// Section starts that follow the singer. Section models put boundaries on the downbeat, but a verse
// or chorus often starts with a pickup: the voice comes in a beat or two before or after the bar
// line. When the vocal stem shows a clear entry (silence, then singing) within a bar of a section
// start, the start moves to the beat where the voice comes in. Everything else stays on the bar.

export interface VocalEnvelope { fps: number; values: ArrayLike<number> }

const ENTRY_SILENCE_S = 1.0; // the voice must have been quiet this long before
const ENTRY_ACTIVE_S = 0.5; // and keep singing for most of this long after
const ONSET_WALKBACK_S = 0.3;

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))];
}

/** RMS per 1/fps second frame. */
export function rmsEnvelope(samples: Float32Array, sampleRate: number, fps = 50): VocalEnvelope {
  const hop = Math.max(1, Math.floor(sampleRate / fps));
  const frames = Math.floor(samples.length / hop);
  const values = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += samples[i] * samples[i];
    values[f] = Math.sqrt(sum / hop);
  }
  return { fps, values };
}

/** Times (s) where the voice comes in after a silence. */
export function vocalEntries({ fps, values }: VocalEnvelope): number[] {
  const env = Array.from(values);
  if (env.length < fps * 2) return [];
  // Keep brief phrases even when the 95th percentile is just stem bleed.
  const sustained = [...env].sort((a, b) => b - a)[Math.ceil(ENTRY_ACTIVE_S * fps) - 1] ?? 0;
  const loud = Math.max(percentile(env, 95), sustained * 0.5);
  if (loud <= 1e-4) return [];
  const noise = percentile(env, 10);
  const threshold = Math.max(1e-4, noise * 4, loud * 0.1);
  const silenceFrames = Math.round(ENTRY_SILENCE_S * fps);
  const activeFrames = Math.round(ENTRY_ACTIVE_S * fps);
  const out: number[] = [];
  let quiet = silenceFrames; // the song start counts as silence
  for (let i = 0; i < env.length; i++) {
    if (env[i] < threshold) {
      quiet++;
      continue;
    }
    if (quiet >= silenceFrames) {
      const window = env.slice(i, i + activeFrames);
      const active = window.filter((v) => v >= threshold).length;
      if (window.length === activeFrames && active >= activeFrames * 0.6) {
        let onset = i;
        const floor = threshold * 0.35;
        while (onset > 0 && i - onset < ONSET_WALKBACK_S * fps && env[onset - 1] >= floor) onset--;
        out.push(onset / fps);
      }
    }
    quiet = 0;
  }
  return out;
}

type Section = { start: number; end: number; label: string };

/**
 * Move each section start (but the first) to a vocal entry within about a bar of it, snapped to the
 * nearest beat. A section never shrinks below a bar, and starts keep their order.
 */
export function alignSectionsToVocals(sections: Section[], entries: number[], beats: number[], beatsPerBar: number): Section[] {
  if (sections.length < 2 || !entries.length || beats.length < 2) return sections;
  const beat = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
  const bar = beat * Math.max(2, beatsPerBar);
  const before = bar * 0.6; // pickups up to ~2 beats ahead of the bar line in 4/4
  const after = bar * 0.85; // late entries up to beat 4
  const out = sections.map((s) => ({ ...s }));
  for (let i = 1; i < out.length; i++) {
    const start = out[i].start;
    let best: number | null = null;
    for (const e of entries) {
      if (e < start - before || e > start + after) continue;
      if (best === null || Math.abs(e - start) < Math.abs(best - start)) best = e;
    }
    if (best === null) continue;
    let nearest = beats[0];
    for (const b of beats) if (Math.abs(b - best) < Math.abs(nearest - best)) nearest = b;
    const target = Math.abs(nearest - best) <= beat * 0.35 ? nearest : best;
    if (Math.abs(target - start) < beat * 0.5) continue; // already on it
    if (target - out[i - 1].start < bar || out[i].end - target < bar) continue;
    out[i].start = target;
    out[i - 1].end = target;
  }
  return out;
}
