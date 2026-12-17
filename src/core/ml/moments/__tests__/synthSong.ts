// A small synthetic band at the envelope rate for moment tests: 120 BPM, 4/4, bars of 2 s.
import { ENVELOPE_SR } from '../sourceEnvelopes';

export const BPM = 120;
export const BEAT = 60 / BPM;
export const BAR = 4 * BEAT;

/** Decay lengths below are written in samples at 11025 Hz. */
const K = ENVELOPE_SR / 11025;

let seed = 7;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };

/** What a drum transcription would report for the synthetic kit. */
export const hits: { kick: number[]; snare: number[]; hihat: number[]; cymbal: number[] } = { kick: [], snare: [], hihat: [], cymbal: [] };

export class Track {
  data: Float32Array;
  constructor(seconds: number) { this.data = new Float32Array(Math.ceil(seconds * ENVELOPE_SR)); }
  add(t: number, wave: (i: number) => number, length: number, gain = 1) {
    const start = Math.round(t * ENVELOPE_SR);
    const n = Math.round(length * ENVELOPE_SR);
    for (let i = 0; i < n && start + i < this.data.length; i++) this.data[start + i] += gain * wave(i);
  }
  kick(t: number) { hits.kick.push(t); this.add(t, (i) => Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-i / (300 * K))) * i / ENVELOPE_SR) * Math.exp(-i / (1300 * K)), 0.3, 0.9); }
  snare(t: number, g = 0.5) { hits.snare.push(t); this.add(t, (i) => (noise() * 0.7 + Math.sin(2 * Math.PI * 190 * i / ENVELOPE_SR) * 0.3) * Math.exp(-i / (500 * K)), 0.15, g); }
  crash(t: number) { hits.cymbal.push(t); this.add(t, (i) => noise() * Math.exp(-i / (9000 * K)), 1.5, 0.6); }
  hat(t: number) { hits.hihat.push(t); this.add(t, (i) => noise() * Math.exp(-i / (120 * K)), 0.04, 0.35); }
  tone(t: number, hz: number, length: number, g = 0.2) {
    this.add(t, (i) => Math.sin(2 * Math.PI * hz * i / ENVELOPE_SR) * Math.min(1, i / (60 * K), (length * ENVELOPE_SR - i) / (200 * K)), length, g);
  }
}

const C_MAJOR = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];

/**
 * Bars: 0-3 pads only; 4 drums come in; 6 bass comes in; 8-10 groove; 11 drum fill; 12-13 build
 * snare in quarters, 14 eighths, 15 sixteenths for two beats then a two-beat stop; 16-23 drop
 * (groove, a crash on its first beat); 24-35 same groove a whole tone up (key change).
 */
export function synthSong() {
  for (const list of Object.values(hits)) list.length = 0;
  const bars = 36;
  const seconds = bars * BAR + 1;
  const drums = new Track(seconds), bass = new Track(seconds), other = new Track(seconds), vocals = new Track(seconds);
  for (let b = 0; b < bars; b++) {
    const t0 = b * BAR;
    const up = b >= 24 ? Math.pow(2, 2 / 12) : 1;
    const chord = C_MAJOR[b % 4].map((f) => f * up);
    const stopBar = b === 15;
    for (const f of chord) other.tone(t0, f, stopBar ? BAR / 2 : BAR, 0.08);
    // A melody line in eighths keeps the key clear.
    for (let k = 0; k < 8 && !(stopBar && k >= 4); k++) other.tone(t0 + k * BEAT / 2, chord[k % 3] * 2, BEAT / 2 * 0.9, 0.06);
    const groove = (b >= 4 && b <= 10) || b >= 16;
    if (groove) {
      for (let k = 0; k < 4; k++) {
        drums.kick(t0 + k * BEAT);
        if (k % 2 === 1) drums.snare(t0 + k * BEAT);
        drums.hat(t0 + k * BEAT + BEAT / 2);
      }
    }
    if (b === 11) {
      drums.kick(t0);
      for (let k = 0; k < 16; k += 1) if (k >= 4) drums.snare(t0 + k * BEAT / 4, 0.3 + k * 0.02);
    }
    if (b >= 12 && b <= 15) {
      const div = b <= 13 ? 4 : b === 14 ? 8 : 16;
      for (let k = 0; k < div; k++) {
        const t = t0 + k * BAR / div;
        if (stopBar && k >= div / 2) break;
        drums.snare(t, 0.35 + 0.1 * (b - 12));
      }
    }
    // A crash opens the drop.
    if (b === 16) drums.crash(t0);
    const bassOn = (b >= 6 && b <= 14) || b >= 16 || (stopBar);
    if (bassOn) for (let k = 0; k < 4 && !(stopBar && k >= 2); k++) bass.tone(t0 + k * BEAT, chord[0] / 4, BEAT * 0.8, 0.4);
  }
  // The singer comes in at bar 8, while the band plays, and again after a break at bar 16.
  for (let b = 8; b < 24; b++) {
    if (b >= 12 && b < 16) continue;
    for (let k = 0; k < 4; k++) vocals.tone(b * BAR + k * BEAT + 0.04, C_MAJOR[b % 4][k % 3] * 2, BEAT * 0.9, 0.1);
  }
  const beats = Array.from({ length: bars * 4 }, (_, i) => i * BEAT);
  return { drums: drums.data, bass: bass.data, other: other.data, vocals: vocals.data, beats, seconds, hits: { kick: [...hits.kick].sort((a, b) => a - b), snare: [...hits.snare].sort((a, b) => a - b), hihat: [...hits.hihat].sort((a, b) => a - b), cymbal: [...hits.cymbal] } };
}
