import { describe, expect, it } from 'vitest';
import {
  computeTimecodeTimestamp,
  formatSecondsToSmpte,
  framesToSmpteParts,
  parseSmpteOffsetToSeconds,
  smptePartsToFrames,
} from '../timecodeMath';
import { generateLtcAudioWav } from '../ltcGenerator';
import { parseFlexibleTimestamp } from '../dawImporter';

const fmt = (p: { hours: number; minutes: number; seconds: number; frames: number }) =>
  [p.hours, p.minutes, p.seconds, p.frames].map((n) => String(n).padStart(2, '0')).join(':');

describe('29.97 drop-frame frame counting (SMPTE 12M)', () => {
  it('skips frame labels 00 and 01 at the start of every minute except multiples of 10', () => {
    // Frame 1799 is the last frame of minute 0; frame 1800 is labelled 00:01:00;02.
    expect(fmt(framesToSmpteParts(1799, 29.97))).toBe('00:00:59:29');
    expect(fmt(framesToSmpteParts(1800, 29.97))).toBe('00:01:00:02');
    // Minute 2 starts at frame 1800 + 1798 = 3598.
    expect(fmt(framesToSmpteParts(3597, 29.97))).toBe('00:01:59:29');
    expect(fmt(framesToSmpteParts(3598, 29.97))).toBe('00:02:00:02');
  });

  it('does not drop frames at 10-minute boundaries', () => {
    // 10 minutes of drop-frame = 17982 frames.
    expect(fmt(framesToSmpteParts(17981, 29.97))).toBe('00:09:59:29');
    expect(fmt(framesToSmpteParts(17982, 29.97))).toBe('00:10:00:00');
    expect(fmt(framesToSmpteParts(17983, 29.97))).toBe('00:10:00:01');
    // Minute 11 does drop again.
    expect(fmt(framesToSmpteParts(17982 + 1800, 29.97))).toBe('00:11:00:02');
  });

  it('labels one hour of real time as 01:00:00:00', () => {
    // 6 × 17982 = 107892 frames per drop-frame hour.
    expect(fmt(framesToSmpteParts(107892, 29.97))).toBe('01:00:00:00');
  });

  it('round-trips labels and frame counts across a full hour', () => {
    for (let f = 0; f < 107892 + 50; f += 7) {
      const p = framesToSmpteParts(f, 29.97);
      expect(smptePartsToFrames(p.hours, p.minutes, p.seconds, p.frames, 29.97)).toBe(f);
    }
  });

  it('leaves non-drop rates untouched', () => {
    expect(fmt(framesToSmpteParts(1800, 30))).toBe('00:01:00:00');
    expect(fmt(framesToSmpteParts(1500, 25))).toBe('00:01:00:00');
  });

  it('computeTimecodeTimestamp shows drop-frame SMPTE with the ; separator', () => {
    // 3600 s of real time at 29.97 fps is 107892 frames = 01:00:00;00 in drop-frame.
    const t = computeTimecodeTimestamp(0, 29.97, 3600, 0);
    expect(t.totalFrames).toBe(107892);
    expect(t.formattedAbsoluteSmpte).toBe('01:00:00;00');
    expect([t.hours, t.minutes, t.seconds, t.frames]).toEqual([1, 0, 0, 0]);

    // 1800 frames after 0 = 00:01:00;02
    const t2 = computeTimecodeTimestamp(1800 / 29.97, 29.97, 0, 0);
    expect(t2.formattedAbsoluteSmpte).toBe('00:01:00;02');
  });

  it('parses drop-frame offsets (with ; or :) back to the same real time', () => {
    expect(parseSmpteOffsetToSeconds('01:00:00;00', 29.97)).toBeCloseTo(107892 / 29.97, 9);
    expect(parseSmpteOffsetToSeconds('00:10:00:00', 29.97)).toBeCloseTo(17982 / 29.97, 9);
    expect(formatSecondsToSmpte(parseSmpteOffsetToSeconds('00:01:00;02', 29.97), 29.97)).toBe('00:01:00;02');
    // Non-drop stays the same.
    expect(parseSmpteOffsetToSeconds('00:01:00:00', 30)).toBe(60);
  });

  it('imports DAW drop-frame timestamps using drop-frame counting', () => {
    expect(parseFlexibleTimestamp('00:10:00;00', 29.97)).toBe(Number((17982 / 29.97).toFixed(4)));
    expect(parseFlexibleTimestamp('00:01:00;02', 29.97)).toBe(Number((1800 / 29.97).toFixed(4)));
    // Labels 00 and 01 do not exist at the start of a non-tenth minute.
    expect(parseFlexibleTimestamp('00:01:00;00', 29.97)).toBeNull();
  });
});

/** Minimal biphase-mark LTC decoder for 16-bit mono PCM WAVs produced by generateLtcAudioWav. */
async function decodeLtcLabels(blob: Blob, sampleRate: number, fps: number): Promise<{ label: string; df: number }[]> {
  const buf = new DataView(await blob.arrayBuffer());
  const n = (buf.byteLength - 44) / 2;
  const sign = (i: number) => (buf.getInt16(44 + i * 2, true) >= 0 ? 1 : -1);
  const bitLen = sampleRate / (fps * 80);
  const bits: number[] = [];
  let last = 0;
  let prev = sign(0);
  let pendingHalf = false;
  for (let i = 1; i < n; i++) {
    const s = sign(i);
    if (s === prev) continue;
    const gap = i - last;
    last = i;
    prev = s;
    if (gap > bitLen * 0.75) {
      bits.push(0);
      pendingHalf = false;
    } else if (pendingHalf) {
      bits.push(1);
      pendingHalf = false;
    } else {
      pendingHalf = true;
    }
  }
  const sync = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1];
  const bcd = (f: number[], o: number, c: number) => f.slice(o, o + c).reduce((a, b, k) => a + (b << k), 0);
  const out: { label: string; df: number }[] = [];
  for (let i = 80; i <= bits.length; i++) {
    const frame = bits.slice(i - 80, i);
    if (!sync.every((b, k) => frame[64 + k] === b)) continue;
    const ff = bcd(frame, 0, 4) + 10 * bcd(frame, 8, 2);
    const ss = bcd(frame, 16, 4) + 10 * bcd(frame, 24, 3);
    const mm = bcd(frame, 32, 4) + 10 * bcd(frame, 40, 3);
    const hh = bcd(frame, 48, 4) + 10 * bcd(frame, 56, 2);
    out.push({ label: fmt({ hours: hh, minutes: mm, seconds: ss, frames: ff }), df: frame[10] });
  }
  return out;
}

describe('LTC generator drop-frame numbering', () => {
  it('encodes drop-frame labels across a minute boundary with the DF flag set', async () => {
    const sampleRate = 48000;
    // Start 1 s before 00:01:00;02 (frame 1800).
    const startSeconds = (1800 - 30) / 29.97;
    const blob = generateLtcAudioWav(2, 29.97, startSeconds, sampleRate);
    const frames = await decodeLtcLabels(blob, sampleRate, 29.97);
    const labels = frames.map((f) => f.label);
    const idx = labels.indexOf('00:00:59:29');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(labels[idx + 1]).toBe('00:01:00:02');
    expect(labels).not.toContain('00:01:00:00');
    expect(labels).not.toContain('00:01:00:01');
    expect(frames.every((f) => f.df === 1)).toBe(true);
  });

  it('does not drop frames at the 10-minute boundary', async () => {
    const sampleRate = 48000;
    const startSeconds = (17982 - 30) / 29.97;
    const blob = generateLtcAudioWav(2, 29.97, startSeconds, sampleRate);
    const labels = (await decodeLtcLabels(blob, sampleRate, 29.97)).map((f) => f.label);
    const idx = labels.indexOf('00:09:59:29');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(labels[idx + 1]).toBe('00:10:00:00');
    expect(labels[idx + 2]).toBe('00:10:00:01');
    // The stream starts 30 frames before 00:10:00;00, i.e. at 00:09:58;29 (non-drop would say 00:09:58:12).
    expect(labels).not.toContain('00:09:58:15');
  });
});
