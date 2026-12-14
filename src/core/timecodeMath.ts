import { TimecodeFrameRate, TimecodeTimestamp } from '../types/cueforge';

/**
 * grandMA3 internal clock resolution: 1 second = 16,777,216 (2^24) ticks.
 */
export const MA3_TICKS_PER_SECOND = 16777216;

/** True for 29.97 fps, which CueForge always treats as SMPTE drop-frame. */
export function isDropFrameRate(frameRate: TimecodeFrameRate): boolean {
  return frameRate === 29.97;
}

/** Integer frame base used for HH:MM:SS:FF labels (30 for 29.97/30, 25, 24). */
export function nominalFpsFor(frameRate: TimecodeFrameRate): number {
  return frameRate === 29.97 ? 30 : frameRate;
}

// Drop-frame constants (SMPTE 12M): labels ;00 and ;01 are skipped at the start of
// every minute except minutes 00, 10, 20, 30, 40, 50.
const DF_FRAMES_PER_MINUTE = 30 * 60 - 2; // 1798
const DF_FRAMES_PER_10_MINUTES = DF_FRAMES_PER_MINUTE * 10 + 2; // 17982

export interface SmpteParts {
  hours: number;
  minutes: number;
  seconds: number;
  frames: number;
}

/**
 * Converts an absolute frame count into an SMPTE label. Uses drop-frame
 * numbering for 29.97 fps and plain counting for every other rate.
 */
export function framesToSmpteParts(totalFrames: number, frameRate: TimecodeFrameRate): SmpteParts {
  const nominalFps = nominalFpsFor(frameRate);
  let labelFrames = Math.max(0, Math.floor(totalFrames));
  if (isDropFrameRate(frameRate)) {
    const tens = Math.floor(labelFrames / DF_FRAMES_PER_10_MINUTES);
    const rem = labelFrames % DF_FRAMES_PER_10_MINUTES;
    // First minute of each 10-minute block keeps all 1800 labels; each of the other 9 drops 2.
    const droppedInBlock = rem < 2 ? 0 : 2 * Math.floor((rem - 2) / DF_FRAMES_PER_MINUTE);
    labelFrames += 18 * tens + droppedInBlock;
  }
  const wholeSecondsTotal = Math.floor(labelFrames / nominalFps);
  return {
    hours: Math.floor(wholeSecondsTotal / 3600),
    minutes: Math.floor((wholeSecondsTotal % 3600) / 60),
    seconds: wholeSecondsTotal % 60,
    frames: labelFrames % nominalFps,
  };
}

/**
 * Converts an SMPTE label into an absolute frame count (inverse of framesToSmpteParts).
 * Returns null for labels that do not exist in drop-frame (;00 and ;01 at a dropped minute).
 */
export function smptePartsToFrames(
  hours: number,
  minutes: number,
  seconds: number,
  frames: number,
  frameRate: TimecodeFrameRate
): number | null {
  const nominalFps = nominalFpsFor(frameRate);
  const labelFrames = (hours * 3600 + minutes * 60 + seconds) * nominalFps + frames;
  if (!isDropFrameRate(frameRate)) return labelFrames;
  if (seconds === 0 && frames < 2 && minutes % 10 !== 0) return null;
  const totalMinutes = hours * 60 + minutes;
  return labelFrames - 2 * (totalMinutes - Math.floor(totalMinutes / 10));
}

/** Formats SMPTE parts, using the conventional ";" before the frames for drop-frame. */
export function formatSmpteParts(parts: SmpteParts, frameRate: TimecodeFrameRate): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const sep = isDropFrameRate(frameRate) ? ';' : ':';
  return `${pad(parts.hours)}:${pad(parts.minutes)}:${pad(parts.seconds)}${sep}${pad(parts.frames)}`;
}

/**
 * Converts an audio timestamp in seconds into a complete `TimecodeTimestamp`
 * preserving exact frame alignment, configurable offset, and latency compensation.
 *
 * Do NOT introduce any additional timing offset without explicit configuration.
 */
export function computeTimecodeTimestamp(
  rawAudioSeconds: number,
  frameRate: TimecodeFrameRate,
  timecodeOffsetSeconds: number = 0,
  latencyCompensationMs: number = 0
): TimecodeTimestamp {
  const latencySeconds = latencyCompensationMs / 1000;
  // Relative time within the song after latency compensation (clamped to >= 0)
  const relativeSeconds = Math.max(0, rawAudioSeconds + latencySeconds);
  // Final absolute time including configured timecode offset
  const absoluteSeconds = Math.max(0, timecodeOffsetSeconds + relativeSeconds);

  // Use exact frame math based on configured frame rate
  const totalFrames = Math.round(absoluteSeconds * frameRate);
  const relativeFrames = Math.round(relativeSeconds * frameRate);

  // Decompose into HH:MM:SS:FF (drop-frame labels for 29.97)
  const exactSecFromFrames = totalFrames / frameRate;
  const smpte = framesToSmpteParts(totalFrames, frameRate);
  const { hours, minutes, seconds, frames } = smpte;
  const formattedAbsoluteSmpte = formatSmpteParts(smpte, frameRate);

  // Relative display: MM:SS.mmm (with hours if >= 3600s)
  const relWholeSeconds = Math.floor(relativeSeconds);
  const relMillis = Math.round((relativeSeconds - relWholeSeconds) * 1000);
  const relMin = Math.floor(relWholeSeconds / 60);
  const relSec = relWholeSeconds % 60;
  const formattedRelative = `${String(relMin).padStart(2, '0')}:${String(relSec).padStart(2, '0')}.${String(relMillis).padStart(3, '0')}`;

  // grandMA3 native time format: XhXXmXX.XXXs
  const ma3Hours = Math.floor(exactSecFromFrames / 3600);
  const ma3Minutes = Math.floor((exactSecFromFrames % 3600) / 60);
  const ma3RemSeconds = (exactSecFromFrames % 60).toFixed(3);
  const formattedMa3Time = `${ma3Hours}h${String(ma3Minutes).padStart(2, '0')}m${ma3RemSeconds.padStart(6, '0')}s`;

  // grandMA3 internal ticks derived from exact frame-aligned absolute time
  const ma3InternalTicks = Math.round(exactSecFromFrames * MA3_TICKS_PER_SECOND);

  return {
    rawAudioSeconds,
    relativeSeconds,
    absoluteSeconds: exactSecFromFrames,
    totalFrames,
    relativeFrames,
    formattedRelative,
    formattedAbsoluteSmpte,
    formattedMa3Time,
    ma3InternalTicks,
    hours,
    minutes,
    seconds,
    frames,
  };
}

/**
 * Parses an SMPTE string (HH:MM:SS:FF, or HH:MM:SS;FF for drop-frame) into seconds
 * at the given frame rate. 29.97 is always read as drop-frame. Returns 0 if invalid.
 */
export function parseSmpteOffsetToSeconds(
  smpte: string,
  frameRate: TimecodeFrameRate
): number {
  const parts = smpte.trim().replace(/[;.]/g, ':').split(':').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0)) {
    return 0;
  }
  const [hh, mm, ss, ff] = parts;
  const totalFrames = smptePartsToFrames(hh, mm, ss, ff, frameRate);
  // A dropped label (e.g. 00:01:00;00) maps to the next real frame (;02).
  const frames = totalFrames ?? smptePartsToFrames(hh, mm, ss, 2, frameRate)!;
  return frames / frameRate;
}

/**
 * Formats seconds into an SMPTE offset string (HH:MM:SS:FF).
 */
export function formatSecondsToSmpte(
  seconds: number,
  frameRate: TimecodeFrameRate
): string {
  return computeTimecodeTimestamp(seconds, frameRate, 0, 0).formattedAbsoluteSmpte;
}
