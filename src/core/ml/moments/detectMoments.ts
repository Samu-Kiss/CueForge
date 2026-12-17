// Musical moments a lighting designer cues by hand: a part breaking a silence, the band stopping
// and slamming back in, the drums doubling (or halving) their speed, a fill that breaks the groove,
// the bass or melody changing rhythm, a key change. Everything is measured on the beat grid, so
// "speed" means notes per beat and patterns are compared bar by bar.
//
// Level 1 moments are the big ones and always shown; level 2 ones are finer and shown from a
// medium sensitivity up.

import { ENVELOPE_LATENCY, type DrumHits, type SourceEnvelope, type SourceEnvelopes, type SourceName } from './sourceEnvelopes';

export type MomentKind = 'accent' | 'crescendo' | 'solo' | 'entry' | 'stop' | 'return' | 'double-time' | 'half-time' | 'drop' | 'fill' | 'pattern' | 'key-change' | 'crash' | 'roll';
export type MomentSource = 'drums' | 'bass' | 'melody' | 'vocals' | 'band';

export interface SongMoment {
  end?: number;
  openingKick?: boolean;
  sourceName?: string;
  time: number;
  kind: MomentKind;
  source: MomentSource;
  level: 1 | 2;
  label: string;
  reason: string;
  /** 0..1 */
  strength: number;
}

const SLOTS = 4; // sixteenth notes per beat
const PART_NAME: Record<MomentSource, string> = { drums: 'Drums', bass: 'Bass', melody: 'Melody', vocals: 'Vocals', band: 'Band' };

function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Array.from(values).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))];
}
const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
const median = (v: number[]) => percentile(v, 50);

/** Shared notes over all notes of two 0/1 patterns (1 when both are empty). */
function jaccard(a: number[], b: number[]): number {
  let both = 0, either = 0;
  for (let i = 0; i < a.length; i++) { if (a[i] && b[i]) both++; if (a[i] || b[i]) either++; }
  return either ? both / either : 1;
}

/** Per-beat activity (0..1) and per-sixteenth onset strength (0..1) of one part. */
interface PartGrid { activity: number[]; slots: number[]; hits: boolean[]; present: boolean }

function partOnGrid(env: SourceEnvelopes, name: SourceName, beats: number[]): PartGrid | null {
  const source = env.sources[name];
  if (!source) return null;
  const { fps } = env;
  const frames = source.rms.length;
  const frame = (t: number) => Math.max(0, Math.min(frames - 1, Math.round((t - ENVELOPE_LATENCY) * fps)));
  const n = beats.length;
  const period = (i: number) => (i + 1 < n ? beats[i + 1] - beats[i] : beats[i] - beats[i - 1]);
  const activity: number[] = [];
  const slots: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = period(i);
    const a = frame(beats[i]);
    // Frames whose window reaches into the next beat belong to it (a hit right on the next beat).
    const b = Math.max(a + 1, frame(beats[i] + p - ENVELOPE_LATENCY));
    // Peak level in the beat: a short hit counts as playing.
    let peak = 0;
    for (let f = a; f < b; f++) peak = Math.max(peak, source.rms[f]);
    activity.push(peak);
    for (let k = 0; k < SLOTS; k++) {
      const t = beats[i] + (k * p) / SLOTS;
      const lo = frame(t - p / (2 * SLOTS));
      const hi = Math.max(lo, frame(t + p / (2 * SLOTS)) - 1);
      let peak = 0;
      for (let f = lo; f <= hi; f++) peak = Math.max(peak, source.flux[f]);
      slots.push(peak);
    }
  }
  // A short phrase can occupy less than 5% of the song. Require several
  // active beats so an isolated transient cannot set the reference alone.
  const sustained = [...activity].sort((a, b) => b - a)[2] ?? 0;
  const loud = Math.max(percentile(activity, 95), sustained * 0.25);
  if (loud <= 1e-6) return { activity: activity.map(() => 0), slots: slots.map(() => 0), hits: slots.map(() => false), present: false };
  const normActivity = activity.map((v) => Math.min(1, v / loud));
  // Onsets are compared with the strong ones while the part plays.
  const playing = slots.filter((_, s) => normActivity[Math.floor(s / SLOTS)] > 0.15);
  const strong = percentile(playing.length ? playing : slots, 90) || 1;
  const normSlots = slots.map((v) => Math.min(1, v / strong));
  const hits = normSlots.map((v, s) => v >= 0.35 && normActivity[Math.floor(s / SLOTS)] > 0.08);
  return { activity: normActivity, slots: normSlots, hits, present: true };
}

const SILENT = 0.06;
const ACTIVE = 0.15;

/** A part comes in after at least two bars of silence (or at the start) and keeps playing. */
/**
 * Where a sound really starts near `t`: the grid puts it on the nearest sixteenth, but the attack in
 * the part's own onsets can sit a little before or after (a pickup, a laid-back entry, a grid a few
 * milliseconds off). Picks the first frame that reaches half of the strongest onset in the window.
 */
export function exactOnset(source: SourceEnvelope | undefined, fps: number, t: number, before: number, after: number): number {
  if (!source) return t;
  const frames = source.flux.length;
  const lo = Math.max(1, Math.floor((t - before - ENVELOPE_LATENCY) * fps));
  const hi = Math.min(frames - 1, Math.ceil((t + after - ENVELOPE_LATENCY) * fps));
  if (hi <= lo) return t;
  let peak = 0;
  for (let f = lo; f <= hi; f++) peak = Math.max(peak, source.flux[f]);
  if (peak <= 1e-6) return t;
  for (let f = lo; f <= hi; f++) if (source.flux[f] >= 0.5 * peak) return Math.max(0, f / fps + ENVELOPE_LATENCY);
  return t;
}

/** A crash: a loud cymbal hit that keeps ringing (a hi-hat dies away within a tenth of a second). */
export function isCrashAt(cymbals: SourceEnvelope, fps: number, t: number): boolean {
  const f0 = Math.max(0, Math.round((t - ENVELOPE_LATENCY) * fps));
  const n = cymbals.rms.length;
  let hit = 0;
  for (let f = f0; f <= Math.min(n - 1, f0 + 4); f++) hit = Math.max(hit, cymbals.rms[f]);
  if (hit <= 1e-6) return false;
  // 0.3 to 0.8 s after the hit.
  const a = Math.min(n, f0 + Math.round(0.3 * fps));
  const b = Math.min(n, f0 + Math.round(0.8 * fps));
  if (b - a < 3) return false;
  // It rings without dipping: quick hits (a roll, hats) leave gaps between them.
  const ring = Array.from(cymbals.rms.subarray(a, b)).sort((x, y) => x - y);
  return ring[Math.floor(ring.length * 0.2)] >= 0.3 * hit;
}

const HIT_NAME: Record<keyof DrumHits, string> = { kick: 'kick', snare: 'snare', tom: 'toms', hihat: 'hi-hat', cymbal: 'cymbal' };

/** The transcribed hit nearest to `t` within `within` seconds: its class and time. */
function nearestHit(hits: DrumHits, t: number, within: number, classes = Object.keys(hits) as (keyof DrumHits)[]): { kind: keyof DrumHits; time: number } | null {
  let best: { kind: keyof DrumHits; time: number } | null = null;
  for (const kind of classes) {
    for (const time of hits[kind] ?? []) {
      if (Math.abs(time - t) <= within && (!best || Math.abs(time - t) < Math.abs(best.time - t))) best = { kind, time };
    }
  }
  return best;
}

/**
 * A transcribed cymbal hit that is a crash: it opens a phrase (no cymbal just before) and, when the
 * cymbal band is there to hear it, rings. Ride and crash-ride patterns repeat every beat or faster.
 */
function isCrashHit(env: SourceEnvelopes, t: number, beat: number): boolean {
  const cymbal = env.drumHits?.cymbal ?? [];
  // Nothing on the cymbals in the beat and a half before: it opens something.
  const alone = !cymbal.some((u) => u < t - 0.02 && t - u < 1.5 * beat);
  if (!alone) return false;
  return env.sources.cymbals ? isCrashAt(env.sources.cymbals, env.fps, t) : true;
}

/** Which piece of the kit plays at `t`: the transcribed hit there, or the band with the strongest onset. */
function drumPieceAt(env: SourceEnvelopes, t: number, beat = 0.5): string | null {
  if (env.drumHits) {
    // Kick and snare first: a cymbal over the kick on a downbeat names the crash elsewhere.
    const hit = nearestHit(env.drumHits, t, 0.05, ['kick', 'snare', 'tom']) ?? nearestHit(env.drumHits, t, 0.05, ['cymbal', 'hihat']);
    if (hit) return hit.kind === 'cymbal' ? (isCrashHit(env, hit.time, beat) ? 'crash' : 'cymbal') : HIT_NAME[hit.kind];
  }
  let best: string | null = null;
  let bestScore = 0;
  for (const name of ['kick', 'snare', 'cymbals'] as const) {
    const src = env.sources[name];
    if (!src) continue;
    const f0 = Math.round((t - ENVELOPE_LATENCY) * env.fps);
    let peak = 0;
    let energy = 0;
    for (let f = Math.max(0, f0 - 2); f <= Math.min(src.flux.length - 1, f0 + 3); f++) {
      peak = Math.max(peak, src.flux[f]);
      energy = Math.max(energy, src.rms[f]);
    }
    // Flux is normalized independently per band. Tiny leakage can have
    // huge normalized peaks, so cap the onset weight and compare levels.
    const score = Math.min(peak, 2) * energy;
    if (peak > 0.4 && score > bestScore) { bestScore = score; best = name; }
  }
  if (best === 'cymbals') return env.sources.cymbals && isCrashAt(env.sources.cymbals, env.fps, t) ? 'crash' : 'hi-hat';
  return best;
}

/** Crashes: loud, ringing cymbal hits. One that opens a phrase (no crash in the two bars before) is a level 1 moment. */
function crashes(env: SourceEnvelopes, beats: number[], bpb: number, firstBar: number): SongMoment[] {
  if (env.drumHits?.cymbal) return transcribedCrashes(env, beats, bpb, firstBar);
  const cym = env.sources.cymbals;
  if (!cym || !env.separated) return [];
  const loud = percentile(cym.rms, 97);
  if (loud <= 1e-6) return [];
  const out: SongMoment[] = [];
  const bar = beats.length > bpb ? (beats[beats.length - 1] - beats[0]) / ((beats.length - 1) / bpb) : 2;
  const downbeats = beats.filter((_, i) => i >= firstBar && (i - firstBar) % bpb === 0);
  let last = -Infinity;
  for (let f = 1; f < cym.flux.length - 1; f++) {
    if (cym.flux[f] < 0.7 || cym.flux[f] < cym.flux[f - 1] || cym.flux[f] < cym.flux[f + 1]) continue;
    const t = f / env.fps + ENVELOPE_LATENCY;
    if (t - last < 0.5) continue;
    let hit = 0;
    for (let k = f; k <= Math.min(cym.rms.length - 1, f + 4); k++) hit = Math.max(hit, cym.rms[k]);
    if (hit < 0.6 * loud || !isCrashAt(cym, env.fps, t)) continue;
    const onDownbeat = downbeats.some((d) => Math.abs(d - t) < 0.12);
    const opens = t - last > 2 * bar;
    last = t;
    out.push({ time: t, kind: 'crash', source: 'drums', level: onDownbeat && opens ? 1 : 2, label: 'Crash', strength: Math.min(1, hit / loud),
      reason: onDownbeat ? 'A crash cymbal on the downbeat.' : 'A crash cymbal.' });
  }
  return out;
}

const barLength = (beats: number[], bpb: number) => (beats.length > bpb ? (beats[beats.length - 1] - beats[0]) / ((beats.length - 1) / bpb) : 2);

/** Crashes from the transcribed cymbal hits. */
function transcribedCrashes(env: SourceEnvelopes, beats: number[], bpb: number, firstBar: number): SongMoment[] {
  const bar = barLength(beats, bpb);
  const downbeats = beats.filter((_, i) => i >= firstBar && (i - firstBar) % bpb === 0);
  const out: SongMoment[] = [];
  let last = -Infinity;
  const beat = bar / bpb;
  for (const t of env.drumHits?.cymbal ?? []) {
    if (!isCrashHit(env, t, beat)) continue;
    const onDownbeat = downbeats.some((d) => Math.abs(d - t) < 0.12);
    const opens = t - last > 2 * bar;
    last = t;
    out.push({ time: t, kind: 'crash', source: 'drums', level: onDownbeat && opens ? 1 : 2, label: 'Crash', strength: onDownbeat ? 0.9 : 0.6,
      reason: onDownbeat ? 'A crash cymbal on the downbeat.' : 'A crash cymbal.' });
  }
  return out;
}

/**
 * Snare rolls: snare hits on almost every sixteenth (or faster) for at least two beats, leading into
 * a downbeat. A roll of a bar or more, or one getting louder, is a level 1 moment ("Snare roll").
 */
function rolls(env: SourceEnvelopes, beats: number[], bpb: number, firstBar: number): SongMoment[] {
  if (env.drumHits && (env.drumHits.snare || env.drumHits.tom)) return transcribedRolls(env.drumHits, beats, bpb, firstBar);
  const snare = partOnGrid(env, 'snare', beats);
  if (!snare?.present || !env.separated) return [];
  const out: SongMoment[] = [];
  const busy = (i: number) => snare.hits.slice(i * SLOTS, (i + 1) * SLOTS).filter(Boolean).length >= SLOTS - 1 && snare.activity[i] > 0.2;
  let i = 0;
  while (i < beats.length) {
    if (!busy(i)) { i++; continue; }
    let j = i;
    while (j + 1 < beats.length && busy(j + 1)) j++;
    const length = j - i + 1;
    const end = j + 1; // the beat the roll leads into
    const intoDownbeat = end < beats.length && (end - firstBar) % bpb === 0;
    if (length >= 2 && intoDownbeat) {
      const levels = snare.activity.slice(i, j + 1);
      const rising = levels.length >= 2 && levels[levels.length - 1] > levels[0] * 1.25;
      const big = length >= bpb || rising;
      const time = exactOnset(env.sources.snare, env.fps, beats[i], period(beats, i) / SLOTS, period(beats, i) / SLOTS);
      out.push({ time, kind: 'roll', source: 'drums', level: big ? 1 : 2, label: 'Snare roll', strength: Math.min(1, 0.5 + length / (2 * bpb)),
        reason: `The snare rolls for ${length} beats${rising ? ', getting louder,' : ''} into the next bar.` });
    }
    i = j + 1;
  }
  return out;
}

/**
 * Rolls and tom fills from transcribed hits: snare or tom hits on at least three sixteenths of every
 * beat for two beats or more, into a downbeat. Mostly toms is a "Tom fill"; mostly snare a "Snare roll".
 */
function transcribedRolls(hits: DrumHits, beats: number[], bpb: number, firstBar: number): SongMoment[] {
  const snare = hits.snare ?? [];
  const toms = hits.tom ?? [];
  const inBeat = (list: number[], i: number) => {
    const a = beats[i] - period(beats, i) / (2 * SLOTS);
    const b = a + period(beats, i);
    return list.filter((t) => t >= a && t < b);
  };
  const slotsHit = (i: number) => new Set([...inBeat(snare, i), ...inBeat(toms, i)].map((t) => Math.round(((t - beats[i]) / period(beats, i)) * SLOTS))).size;
  const out: SongMoment[] = [];
  let i = 0;
  while (i < beats.length) {
    if (slotsHit(i) < SLOTS - 1) { i++; continue; }
    let j = i;
    while (j + 1 < beats.length && slotsHit(j + 1) >= SLOTS - 1) j++;
    const length = j - i + 1;
    const end = j + 1;
    if (length >= 2 && end < beats.length && (end - firstBar) % bpb === 0) {
      let s = 0, t = 0;
      for (let k = i; k <= j; k++) { s += inBeat(snare, k).length; t += inBeat(toms, k).length; }
      const first = Math.min(...[...inBeat(snare, i), ...inBeat(toms, i)]);
      const tomFill = t > s;
      out.push({ time: first, kind: 'roll', source: 'drums', level: length >= bpb ? 1 : 2, label: tomFill ? 'Tom fill' : 'Snare roll',
        strength: Math.min(1, 0.5 + length / (2 * bpb)), reason: `${tomFill ? 'The toms play' : 'The snare rolls'} for ${length} beats into the next bar.` });
    }
    i = j + 1;
  }
  return out;
}

function entries(part: PartGrid, source: MomentSource, beats: number[], bpb: number, level: 1 | 2, env?: SourceEnvelopes, name?: SourceName): SongMoment[] {

  const out: SongMoment[] = [];
  let quiet = 2 * bpb; // the song start counts as silence
  for (let i = 0; i < beats.length; i++) {
    if (part.activity[i] < SILENT) { quiet++; continue; }
    if (part.activity[i] >= ACTIVE && quiet >= 2 * bpb) {
      const next = part.activity.slice(i, i + bpb);
      if (next.length === bpb && next.filter((a) => a >= ACTIVE).length >= Math.ceil(bpb * 0.75)) {
        // A part that fades in (a snare roll getting louder) came in at its first quiet notes.
        let first = i;
        const hasHit = (k: number) => part.hits.slice(k * SLOTS, (k + 1) * SLOTS).some(Boolean);
        while (first > 0 && i - first < 2 * bpb && part.activity[first - 1] >= SILENT && hasHit(first - 1)) first--;
        // The first hit, which can be a pickup just before the beat.
        let time = beats[first];
        for (let s = Math.max(0, first * SLOTS - 2); s < first * SLOTS + SLOTS; s++) {
          if (part.hits[s]) { time = slotTime(beats, s); break; }
        }
        // From the sixteenth on the grid to the attack itself.
        const slot = period(beats, first) / SLOTS;
        // The drums: the first transcribed hit when there is one (ADTOF places hits to 10 ms).
        const transcribed = source === 'drums' && env?.drumHits ? nearestHit(env.drumHits, time, slot * 1.5) : null;
        if (transcribed) time = transcribed.time;
        else if (env && name) time = exactOnset(env.sources[name], env.fps, time, slot * 0.75, slot * 0.75);
        const piece = source === 'drums' && env ? drumPieceAt(env, time, period(beats, first)) : null;
        out.push({ time, kind: 'entry', source, level, label: `${PART_NAME[source]} in${piece ? ` · ${titleCase(piece)}` : ''}`, strength: Math.min(1, mean(next)),
          reason: `${PART_NAME[source]} start${source === 'drums' ? '' : 's'} playing after ${Math.round(quiet / bpb)} bars of silence.` });
      }
    }
    if (part.activity[i] >= ACTIVE) quiet = 0; // in between (bleed, a window edge) neither counts nor resets
  }
  return out;
}

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const period = (beats: number[], i: number) => (i + 1 < beats.length ? beats[i + 1] - beats[i] : beats[i] - beats[Math.max(0, i - 1)]);

function slotTime(beats: number[], slot: number): number {
  const i = Math.floor(slot / SLOTS);
  const p = i + 1 < beats.length ? beats[i + 1] - beats[i] : beats[i] - beats[Math.max(0, i - 1)];
  return beats[i] + ((slot % SLOTS) * p) / SLOTS;
}

/** The band drops out for up to two bars, then slams back in: a stop and a return. */
function stops(mix: PartGrid, parts: PartGrid[], beats: number[], bpb: number, separated: boolean): SongMoment[] {
  const out: SongMoment[] = [];
  for (let i = 2 * bpb; i < beats.length - 1; i++) {
    const before = mix.activity.slice(i - 2 * bpb, i);
    const ref = median(before);
    if (ref < 0.3 || mix.activity[i - 1] < 0.5 * ref) continue;
    const partsWerePlaying = parts.filter((p) => p.present && mean(p.activity.slice(i - bpb, i)) >= ACTIVE);
    const partsStop = partsWerePlaying.filter((p) => p.activity[i] < SILENT * 2);
    // From mix bands only a real drop in level counts; with stems, most parts stopping does too.
    const dropped = mix.activity[i] < 0.3 * ref || (separated && partsWerePlaying.length >= 2 && partsStop.length >= Math.max(2, partsWerePlaying.length - 1) && mix.activity[i] < 0.45 * ref);
    if (!dropped) continue;
    let end = i;
    while (end < beats.length && end - i <= 2 * bpb && mix.activity[end] < 0.6 * ref) end++;
    const length = end - i;
    if (end >= beats.length || length > 2 * bpb || mix.activity[end] < 0.6 * ref) continue;
    // Near silence, and the band really comes back (not one kick in a sparse outro).
    if (Math.min(...mix.activity.slice(i, end)) > 0.2) continue;
    if (median(mix.activity.slice(end, end + bpb)) < 0.6 * ref) continue;
    const bars = length / bpb;
    out.push({ time: beats[i], kind: 'stop', source: 'band', level: 2, label: 'Stop', strength: Math.min(1, ref),
      reason: `Most of the band stops for ${length} beat${length === 1 ? '' : 's'}${bars >= 1 ? ` (${bars.toFixed(bars % 1 ? 1 : 0)} bar${bars === 1 ? '' : 's'})` : ''}.` });
    out.push({ time: beats[end], kind: 'return', source: 'band', level: 1, label: 'Back in', strength: Math.min(1, mix.activity[end]),
      reason: `The band comes back in after a ${length}-beat stop.` });
    i = end + bpb; // one stop at a time
  }
  return out;
}

/** Notes per beat in beats [a, b). */
const density = (part: PartGrid, a: number, b: number) => {
  let hits = 0;
  for (let s = a * SLOTS; s < b * SLOTS; s++) if (part.hits[s]) hits++;
  return hits / Math.max(1, b - a);
};

/**
 * How many kick, snare and tom notes each beat has: what sets the feel. Hi-hats and cymbals are left
 * out, because a crash ringing (or the hats opening up) is not the drummer doubling the groove.
 * Transcribed hits first, then the kick and snare bands, then all of the drums.
 */
function grooveDensity(env: SourceEnvelopes, drums: PartGrid, beats: number[]): (a: number, b: number) => number {
  const hits = env.drumHits;
  const shells = hits ? [...(hits.kick ?? []), ...(hits.snare ?? []), ...(hits.tom ?? [])].sort((x, y) => x - y) : [];
  if (shells.length >= 16) {
    // Count each sixteenth slot once (a kick and a snare together are one note of the groove).
    const slotted = new Set<number>();
    let i = 0;
    for (const t of shells) {
      while (i + 1 < beats.length && beats[i + 1] <= t + 0.03) i++;
      const p = period(beats, i);
      slotted.add(i * SLOTS + Math.min(SLOTS - 1, Math.max(0, Math.round(((t - beats[i]) / p) * SLOTS))));
    }
    return (a, b) => { let n = 0; for (let s = a * SLOTS; s < b * SLOTS; s++) if (slotted.has(s)) n++; return n / Math.max(1, b - a); };
  }
  const kick = partOnGrid(env, 'kick', beats);
  const snare = partOnGrid(env, 'snare', beats);
  if (kick?.present && snare?.present) {
    return (a, b) => { let n = 0; for (let s = a * SLOTS; s < b * SLOTS; s++) if (kick.hits[s] || snare.hits[s]) n++; return n / Math.max(1, b - a); };
  }
  return (a, b) => density(drums, a, b);
}

/**
 * The drums double (or halve) their groove and keep it up for at least a bar and a half, or until they
 * stop. A half-time where the band gets louder is a drop.
 */
function speedChanges(part: PartGrid, env: SourceEnvelopes, band: PartGrid[], beats: number[], bpb: number): SongMoment[] {
  const out: SongMoment[] = [];
  const groove = grooveDensity(env, part, beats);
  const w = Math.max(2, Math.round(bpb / 2)); // half-bar windows
  const windows = Math.floor(beats.length / w);
  const d = Array.from({ length: windows }, (_, k) => groove(k * w, (k + 1) * w));
  const playing = Array.from({ length: windows }, (_, k) => mean(part.activity.slice(k * w, (k + 1) * w)) >= ACTIVE);
  const hold = 3; // the new speed must last this many windows (a bar and a half)
  let last = -Infinity;
  let halfFrom: number | null = null; // the groove's speed before a half time, until it comes back
  for (let k = 2; k < windows; k++) {
    if (!playing[k] || !playing[k - 1] || !playing[k - 2]) continue;
    const ref = (d[k - 1] + d[k - 2]) / 2;
    // The speed before must have been steady (not a fill).
    if (Math.abs(d[k - 1] - d[k - 2]) > 0.35 * Math.max(d[k - 1], d[k - 2])) continue;
    // The windows after, up to where the drums stop or the song ends.
    const after: number[] = [];
    for (let j = k; j < Math.min(windows, k + hold) && playing[j]; j++) after.push(d[j]);
    const stopsDead = after.length < hold && k + after.length < windows;
    if (after.length < hold && !stopsDead) continue;
    const t = beats[k * w];
    if (t - last < 0.9 * (beats[Math.min(beats.length - 1, bpb)] - beats[0])) continue;
    // Every window must keep the new speed: one busy half bar (a hit, a fill) is not double time.
    if (ref >= 0.75 && after.every((x) => x >= 1.5 * ref) && d[k] - ref >= 0.75) {
      // Coming out of a half time into the groove from before it is not double time.
      const back = halfFrom !== null && Math.abs(median(after) - halfFrom) <= 0.3 * halfFrom;
      out.push(back
        ? { time: t, kind: 'double-time', source: 'drums', level: 2, label: 'Full time', strength: 0.5,
            reason: `The drums leave the half time and go back to the groove from before (about ${median(after).toFixed(1)} kick and snare notes per beat).` }
        : { time: t, kind: 'double-time', source: 'drums', level: 1, label: 'Double time', strength: Math.min(1, d[k] / ref / 4),
            reason: `The kick and snare go from about ${ref.toFixed(1)} to ${median(after).toFixed(1)} notes per beat${stopsDead ? ' until they stop' : ' and stay there'}.` });
      halfFrom = null;
      last = t;
    } else if (ref >= 1 && after.every((x) => x <= 0.65 * ref) && d[k] > 0) {
      // How full the band sounds: the mix with the bass and the other parts.
      const full = (a: number, b: number) => mean(band.map((p) => mean(p.activity.slice(Math.max(0, a), b))));
      const before = full(k * w - bpb, k * w);
      const louder = full(k * w, k * w + bpb);
      const drop = band.length > 0 && louder >= 1.2 * before && louder >= 0.5;
      halfFrom = ref;
      out.push(drop
        ? { time: t, kind: 'drop', source: 'band', level: 1, label: 'Drop · Half time', strength: Math.min(1, louder),
            reason: `The band gets louder while the drums go to half time (about ${ref.toFixed(1)} to ${median(after).toFixed(1)} kick and snare notes per beat).` }
        : { time: t, kind: 'half-time', source: 'drums', level: 2, label: 'Half time', strength: Math.min(1, ref / Math.max(0.25, d[k]) / 4),
            reason: `The kick and snare go from about ${ref.toFixed(1)} to ${median(after).toFixed(1)} notes per beat and stay there.` });
      last = t;
    }
  }
  return out;
}

/**
 * Compare each bar with the groove of the bars before it. A bar that breaks a steady groove and
 * hands back to it is a fill (drums) ; a new pattern that sticks is a pattern change.
 */
function patternChanges(part: PartGrid, source: MomentSource, beats: number[], bpb: number, firstBar: number, skip: number[]): SongMoment[] {
  const out: SongMoment[] = [];
  const bars = Math.floor((beats.length - firstBar) / bpb);
  const at = (j: number) => firstBar + j * bpb;
  // Patterns are the sixteenth slots that have a note; compared by shared notes over all notes.
  const pattern = (j: number): number[] => part.hits.slice(at(j) * SLOTS, (at(j) + bpb) * SLOTS).map((h) => (h ? 1 : 0));
  const playing = (j: number) => mean(part.activity.slice(at(j), at(j) + bpb)) >= ACTIVE;
  let cooldown = -1;
  for (let j = 2; j < bars - 1; j++) {
    if (j <= cooldown || !playing(j)) continue;
    const refs = [j - 4, j - 3, j - 2, j - 1].filter((r) => r >= 0 && playing(r)).map(pattern);
    if (refs.length < 2) continue;
    let steady = 0, pairs = 0;
    for (let a = 0; a < refs.length; a++) for (let b = a + 1; b < refs.length; b++) { steady += jaccard(refs[a], refs[b]); pairs++; }
    if (steady / pairs < 0.75) continue; // no steady groove to break
    const groove: number[] = refs[0].map((_, s) => (mean(refs.map((r) => r[s])) >= 0.5 ? 1 : 0));
    const here = pattern(j);
    const sim = jaccard(here, groove);
    if (sim >= 0.6) continue;
    const t = beats[at(j)];
    const barEnd = beats[Math.min(beats.length - 1, at(j) + bpb)];
    const barLength = barEnd - t;
    // Around a speed change or a stop every bar looks different: that is not a fill.
    if (skip.some((x) => x >= t - 2 * barLength && x < barEnd + 0.3)) continue;
    const nextSim = jaccard(pattern(j + 1), groove);
    const sticks = j + 2 < bars && jaccard(pattern(j + 1), here) >= 0.7 && nextSim < 0.6;
    // A fill is busy; a bar that mostly drops out is a stop or the end of the part.
    const busy = here.reduce((a, b) => a + b, 0) >= 0.5 * groove.reduce((a, b) => a + b, 0);
    if (source === 'drums' && !sticks && busy) {
      // Start the fill on the first beat that leaves the groove.
      let beat = 0;
      for (let b = 0; b < bpb; b++) {
        if (jaccard(here.slice(b * SLOTS, (b + 1) * SLOTS), groove.slice(b * SLOTS, (b + 1) * SLOTS)) <= 0.5) { beat = b; break; }
      }
      out.push({ time: beats[at(j) + beat], kind: 'fill', source, level: 2, label: 'Drum fill', strength: 1 - sim,
        reason: nextSim >= 0.7 ? 'The drums break their groove for a bar and come back to it.' : 'The drums break their groove, leading into something new.' });
      cooldown = j + 1;
    } else if (sticks) {
      const before = density(part, at(j - 2), at(j));
      const after = density(part, at(j), at(j + 2));
      const change = after > before * 1.5 ? 'more notes' : after < before / 1.5 ? 'fewer notes' : 'a new pattern';
      out.push({ time: t, kind: 'pattern', source, level: 2, label: `${PART_NAME[source]} rhythm change`, strength: 1 - sim,
        reason: `${PART_NAME[source]} switches to ${change} and keeps it (${before.toFixed(1)} → ${after.toFixed(1)} notes per beat).` });
      cooldown = j + 2;
    }
  }
  return out;
}

// Krumhansl-Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function pearson(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/** Best key for a chroma vector: { tonic 0..11, minor, score }. Relative keys count as one (scale 0..11 of the major). */
export function estimateKey(chroma: number[]): { tonic: number; minor: boolean; score: number; scale: number } {
  let best = { tonic: 0, minor: false, score: -1, scale: 0 };
  for (let k = 0; k < 12; k++) {
    for (const minor of [false, true]) {
      const profile = (minor ? MINOR : MAJOR).map((_, i) => (minor ? MINOR : MAJOR)[(i - k + 12) % 12]);
      const score = pearson(chroma, profile);
      if (score > best.score) best = { tonic: k, minor, score, scale: minor ? (k + 3) % 12 : k };
    }
  }
  return best;
}
const keyName = (k: { tonic: number; minor: boolean }) => `${NOTE[k.tonic]}${k.minor ? 'm' : ''}`;

/** The melody and chords settle in a new key for at least eight bars. */
function keyChanges(env: SourceEnvelopes, beats: number[], bpb: number, firstBar: number): SongMoment[] {
  const chroma = env.sources.melody?.chroma;
  if (!chroma) return [];
  const frames = chroma.length / 12;
  const bars = Math.floor((beats.length - firstBar) / bpb);
  const barChroma: number[][] = [];
  for (let j = 0; j < bars; j++) {
    const a = Math.round(beats[firstBar + j * bpb] * env.fps);
    const endBeat = firstBar + (j + 1) * bpb;
    const b = Math.min(frames, Math.round((endBeat < beats.length ? beats[endBeat] : beats[beats.length - 1]) * env.fps));
    const v = new Array(12).fill(0);
    for (let f = a; f < b; f++) for (let c = 0; c < 12; c++) v[c] += chroma[f * 12 + c];
    const total = v.reduce((s, x) => s + x, 0);
    barChroma.push(total > 0 ? v.map((x) => x / total) : v);
  }
  const span = 8;
  const window = (a: number, b: number) => barChroma.slice(Math.max(0, a), Math.min(bars, b)).reduce((acc, v) => acc.map((x, i) => x + v[i]), new Array(12).fill(0));
  const candidates: { j: number; score: number; from: ReturnType<typeof estimateKey>; to: ReturnType<typeof estimateKey> }[] = [];
  for (let j = span; j <= bars - span; j++) {
    const before = window(j - span, j);
    const after = window(j, j + span);
    const from = estimateKey(before);
    const to = estimateKey(after);
    if (from.scale === to.scale || from.score < 0.6 || to.score < 0.6) continue;
    const score = (pearson(after, keyProfile(to)) - pearson(after, keyProfile(from))) + (pearson(before, keyProfile(from)) - pearson(before, keyProfile(to)));
    if (score > 0.5) candidates.push({ j, score, from, to });
  }
  const out: SongMoment[] = [];
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (out.some((m) => Math.abs(m.time - beats[firstBar + c.j * bpb]) < (beats[Math.min(beats.length - 1, span * bpb)] - beats[0]))) continue;
    out.push({ time: beats[firstBar + c.j * bpb], kind: 'key-change', source: 'melody', level: 1, label: `Key change ${keyName(c.from)} → ${keyName(c.to)}`,
      strength: Math.min(1, c.score / 2), reason: `The harmony moves from ${keyName(c.from)} to ${keyName(c.to)} and stays there.` });
  }
  return out;
}
const keyProfile = (k: { tonic: number; minor: boolean }) => (k.minor ? MINOR : MAJOR).map((_, i) => (k.minor ? MINOR : MAJOR)[(i - k.tonic + 12) % 12]);

/**
 * All moments, sorted by time. `firstBar` is the index of the first downbeat in `beats`, so bars
 * line up with the music.
 */
export function detectMoments(env: SourceEnvelopes, beats: number[], beatsPerBar: number, firstDownbeat = 0): SongMoment[] {
  if (beats.length < beatsPerBar * 4 || env.frames < 10) return [];
  const bpb = Math.max(2, beatsPerBar);
  const drums = partOnGrid(env, 'drums', beats);
  const bass = partOnGrid(env, 'bass', beats);
  const melody = partOnGrid(env, 'melody', beats);
  const mix = partOnGrid(env, 'mix', beats);
  const parts = [drums, bass, melody].filter((p): p is PartGrid => Boolean(p));
  const out: SongMoment[] = [];
  const vocals = partOnGrid(env, 'vocals', beats);
  if (drums?.present) out.push(...entries(drums, 'drums', beats, bpb, 1, env, 'drums'));
  if (bass?.present) out.push(...entries(bass, 'bass', beats, bpb, env.separated ? 1 : 2, env, 'bass'));
  if (melody?.present && env.separated) out.push(...entries(melody, 'melody', beats, bpb, 2, env, 'melody'));
  if (vocals?.present) out.push(...entries(vocals, 'vocals', beats, bpb, 1, env, 'vocals'));
  const stopped = mix ? stops(mix, parts, beats, bpb, env.separated) : [];
  out.push(...stopped);
  const stopTimes = stopped.filter((m) => m.kind === 'stop').map((m) => m.time);
  if (drums?.present) {
    const speed = speedChanges(drums, env, [mix, bass, melody].filter((p): p is PartGrid => Boolean(p?.present)), beats, bpb);
    out.push(...speed);
    // Fills need the drums on their own: in the mix, pads and bass make every bar look different.
    if (env.separated) out.push(...patternChanges(drums, 'drums', beats, bpb, firstDownbeat, [...speed.map((m) => m.time), ...stopTimes]));
  }
  // Bass and melody rhythm from mix bands would mostly echo the drums; only with stems.
  if (env.separated) {
    if (bass?.present) out.push(...patternChanges(bass, 'bass', beats, bpb, firstDownbeat, []));
    if (melody?.present) out.push(...patternChanges(melody, 'melody', beats, bpb, firstDownbeat, []));
  }
  out.push(...keyChanges(env, beats, bpb, firstDownbeat));
  out.push(...crashes(env, beats, bpb, firstDownbeat));
  // A roll is a kind of fill: the roll replaces a fill found at the same place.
  const rolled = rolls(env, beats, bpb, firstDownbeat);
  for (const roll of rolled) {
    const fill = out.findIndex((m) => m.kind === 'fill' && Math.abs(m.time - roll.time) < 2 * period(beats, 0) * bpb);
    if (fill >= 0) out.splice(fill, 1);
  }
  out.push(...rolled);

  // A return right where a part enters is one moment: keep the return, mention the part.
  // Parts coming in together are one entry ("Drums + Bass in"). The song's first bar is its start, not a moment.
  const merged: SongMoment[] = [];
  const firstBarEnd = beats[Math.min(beats.length - 1, firstDownbeat + bpb)];
  for (const m of out.sort((a, b) => a.time - b.time || a.level - b.level)) {
    if (m.kind === 'entry' && m.time < firstBarEnd) continue;
    const together = merged.find((x) => x.kind === 'entry' && m.kind === 'entry' && Math.abs(x.time - m.time) < 0.15);
    if (together) {
      together.label = `${together.label.replace(/ in$/, '')} + ${m.label}`;
      together.sourceName = [together.sourceName ?? PART_NAME[together.source], m.sourceName ?? PART_NAME[m.source]].join(' + ');
      together.level = Math.min(together.level, m.level) as 1 | 2;
      together.reason += ` ${m.reason}`;
      continue;
    }
    // A crash on a bigger moment names the cymbal on it ("Back in · Crash").
    const crashed = m.kind === 'crash' ? merged.find((x) => x.kind !== 'crash' && Math.abs(x.time - m.time) < 0.15) : undefined;
    if (crashed) { if (!/Crash/.test(crashed.label)) crashed.label += ' · Crash'; continue; }
    const onCrash = merged.find((x) => x.kind === 'crash' && Math.abs(x.time - m.time) < 0.15);
    if (onCrash) { Object.assign(onCrash, { ...m, label: `${m.label} · Crash`, reason: `${m.reason} ${onCrash.reason}` }); continue; }
    const twin = merged.find((x) => Math.abs(x.time - m.time) < 0.15 && x.source !== m.source && (x.kind === 'return' || m.kind === 'return'));
    if (twin && (m.kind === 'entry' || twin.kind === 'entry')) {
      if (twin.kind === 'entry') Object.assign(twin, { ...m, reason: `${m.reason} ${twin.reason}` });
      else twin.reason += ` ${m.reason}`;
      continue;
    }
    if (merged.some((x) => x.kind === m.kind && x.source === m.source && Math.abs(x.time - m.time) < 0.15)) continue;
    merged.push(m);
  }
  return merged;
}
