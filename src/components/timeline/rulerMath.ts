import type { BeatGridPoint } from '../../types/cueforge';
import type { TimelineViewport } from '../../core/timelineNavigation';

/** Bar-label strides, in bars. */
const BAR_STEPS = [1, 2, 4, 8, 16, 32, 64, 128];
/** Time-label strides, in seconds. */
const TIME_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

export interface GridDensity {
  /** Draw (and label) every Nth bar. */
  barStep: number;
  /** Beats are far enough apart to draw. */
  showBeats: boolean;
}

/**
 * How dense the bar/beat grid can be at this zoom without turning into a solid block:
 * bar labels at least `minBarPx` apart, beat ticks at least `minBeatPx` apart.
 */
export function gridDensity(beatGrid: BeatGridPoint[], viewport: TimelineViewport, width: number, minBarPx = 36, minBeatPx = 7): GridDensity {
  if (beatGrid.length < 2 || width <= 0 || viewport.visibleDurationSeconds <= 0) return { barStep: 1, showBeats: false };
  const pxPerSecond = width / viewport.visibleDurationSeconds;
  const span = beatGrid[beatGrid.length - 1].timestampSeconds - beatGrid[0].timestampSeconds;
  const beatSeconds = span / (beatGrid.length - 1);
  const beatsPerBar = Math.max(1, ...beatGrid.slice(0, 64).map((b) => b.beat));
  const barPx = beatSeconds * beatsPerBar * pxPerSecond;
  const barStep = BAR_STEPS.find((step) => step * barPx >= minBarPx) ?? BAR_STEPS[BAR_STEPS.length - 1];
  return { barStep, showBeats: beatSeconds * pxPerSecond >= minBeatPx };
}

/** Whether this grid point gets a bar line at the given density. */
export const isShownBar = (point: BeatGridPoint, barStep: number) => point.beat === 1 && (point.bar - 1) % barStep === 0;

/** Seconds between time labels so they sit at least `minPx` apart. */
export function timeLabelStep(viewport: TimelineViewport, width: number, minPx = 72): number {
  if (width <= 0) return 60;
  const pxPerSecond = width / Math.max(1e-6, viewport.visibleDurationSeconds);
  return TIME_STEPS.find((step) => step * pxPerSecond >= minPx) ?? TIME_STEPS[TIME_STEPS.length - 1];
}

export function formatRulerTime(seconds: number, step: number): string {
  const sign = seconds < 0 ? '-' : '';
  const abs = Math.abs(seconds);
  const minutes = Math.floor(abs / 60);
  const rest = abs - minutes * 60;
  const decimals = step < 0.5 ? 2 : step < 1 ? 1 : 0;
  const secs = rest.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0');
  return `${sign}${minutes}:${secs}`;
}

/** Index of the first grid point at or after `seconds` (binary search; the grid is sorted). */
export function firstPointAtOrAfter(beatGrid: BeatGridPoint[], seconds: number): number {
  let lo = 0, hi = beatGrid.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beatGrid[mid].timestampSeconds < seconds) lo = mid + 1; else hi = mid;
  }
  return lo;
}
