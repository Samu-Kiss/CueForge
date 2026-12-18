import { BeatGridPoint } from '../types/cueforge';

export interface TimelineViewport {
  /** Start of visible window in seconds (>= 0) */
  startSeconds: number;
  /** Duration of visible window in seconds (<= songDurationSeconds) */
  visibleDurationSeconds: number;
  /** Zoom factor (1x = full song, up to 256x) */
  zoomFactor: number;
}

/**
 * Computes a clamped timeline viewport given a zoom factor, center anchor time, and total duration.
 */
export function computeZoomedViewport(
  songDurationSeconds: number,
  targetZoomFactor: number,
  anchorSeconds: number
): TimelineViewport {
  const safeTotal = Math.max(
    1,
    Number.isFinite(songDurationSeconds) ? songDurationSeconds : 1
  );
  const safeZoom = Number.isFinite(targetZoomFactor) ? targetZoomFactor : 1;
  const safeAnchor = Number.isFinite(anchorSeconds) ? anchorSeconds : 0;
  const zoomFactor = Math.max(1, Math.min(256, safeZoom));
  const visibleDurationSeconds = safeTotal / zoomFactor;

  if (zoomFactor === 1) {
    return {
      startSeconds: 0,
      visibleDurationSeconds: safeTotal,
      zoomFactor: 1,
    };
  }

  // Keep anchor centered inside the viewport while clamping to [0, safeTotal - visibleDurationSeconds]
  const halfWindow = visibleDurationSeconds / 2;
  const maxStart = Math.max(0, safeTotal - visibleDurationSeconds);
  const startSeconds = Math.max(0, Math.min(maxStart, safeAnchor - halfWindow));

  return {
    startSeconds: Number(startSeconds.toFixed(4)),
    visibleDurationSeconds: Number(visibleDurationSeconds.toFixed(4)),
    zoomFactor: Number(zoomFactor.toFixed(2)),
  };
}

/**
 * Zooms keeping `anchorSeconds` at the same place on screen (`anchorRatio`, 0 = left edge,
 * 1 = right edge), as a DAW does under the pointer. Without a ratio the anchor keeps the
 * place it has now, or goes to the middle when it is off screen.
 */
export function zoomViewportAround(
  viewport: TimelineViewport,
  songDurationSeconds: number,
  targetZoomFactor: number,
  anchorSeconds: number,
  anchorRatio?: number
): TimelineViewport {
  const safeTotal = Math.max(1, Number.isFinite(songDurationSeconds) ? songDurationSeconds : 1);
  const zoomFactor = Math.max(1, Math.min(256, Number.isFinite(targetZoomFactor) ? targetZoomFactor : 1));
  if (zoomFactor <= 1.0001) return { startSeconds: 0, visibleDurationSeconds: safeTotal, zoomFactor: 1 };
  const anchor = Math.max(0, Math.min(safeTotal, Number.isFinite(anchorSeconds) ? anchorSeconds : 0));
  let ratio = anchorRatio;
  if (ratio === undefined || !Number.isFinite(ratio)) {
    const onScreen = (anchor - viewport.startSeconds) / Math.max(1e-6, viewport.visibleDurationSeconds);
    ratio = onScreen >= 0 && onScreen <= 1 ? onScreen : 0.5;
  }
  ratio = Math.max(0, Math.min(1, ratio));
  const visibleDurationSeconds = safeTotal / zoomFactor;
  const maxStart = Math.max(0, safeTotal - visibleDurationSeconds);
  const startSeconds = Math.max(0, Math.min(maxStart, anchor - ratio * visibleDurationSeconds));
  // No rounding of the zoom factor: rounded steps made small wheel moves stall.
  return { startSeconds, visibleDurationSeconds, zoomFactor };
}

/** Zoom multiplier for one wheel event, proportional to how far the wheel or trackpad moved. */
export function wheelZoomMultiplier(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  // Lines and pages to pixels, so a mouse notch is about 100 px either way.
  const pixels = deltaY * (deltaMode === 1 ? 33 : deltaMode === 2 ? 800 : 1);
  // One mouse notch (100 px) zooms 1.25×; a trackpad's small deltas zoom a little each.
  const clamped = Math.max(-300, Math.min(300, pixels));
  return Math.pow(1.25, -clamped / 100);
}

/**
 * Pans an existing viewport by a delta in seconds, clamping to [0, songDurationSeconds].
 */
export function panViewport(
  viewport: TimelineViewport,
  deltaSeconds: number,
  songDurationSeconds: number
): TimelineViewport {
  const safeTotal = Math.max(
    1,
    Number.isFinite(songDurationSeconds) ? songDurationSeconds : 1
  );
  const safeDelta = Number.isFinite(deltaSeconds) ? deltaSeconds : 0;
  const maxStart = Math.max(0, safeTotal - viewport.visibleDurationSeconds);
  const startSeconds = Math.max(
    0,
    Math.min(maxStart, viewport.startSeconds + safeDelta)
  );
  return {
    ...viewport,
    startSeconds: Number(startSeconds.toFixed(4)),
  };
}

/**
 * Converts a timestamp (seconds) to a percentage [0..100] within the active viewport.
 * Returns null if the timestamp lies outside the visible window.
 */
export function timeToViewportPercent(
  timestampSeconds: number,
  viewport: TimelineViewport
): number | null {
  if (!Number.isFinite(timestampSeconds)) {
    return null;
  }
  const endSeconds = viewport.startSeconds + viewport.visibleDurationSeconds;
  const eps = 1e-4;
  if (timestampSeconds < viewport.startSeconds - eps || timestampSeconds > endSeconds + eps) {
    return null;
  }
  const pct =
    ((timestampSeconds - viewport.startSeconds) /
      Math.max(0.0001, viewport.visibleDurationSeconds)) *
    100;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Clamps a candidate marker or playhead timestamp to [0, songDurationSeconds] with millisecond precision.
 * Shared by pointer drag, playhead scrub, and keyboard arrow-key movement.
 */
export function clampMarkerTime(
  candidateSeconds: number,
  songDurationSeconds: number
): number {
  if (!Number.isFinite(candidateSeconds)) {
    return 0;
  }
  const safeDuration = Math.max(
    0,
    Number.isFinite(songDurationSeconds) ? songDurationSeconds : 0
  );
  return Number(Math.max(0, Math.min(safeDuration, candidateSeconds)).toFixed(3));
}

/**
 * Converts a normalized horizontal pointer ratio [0..1] within the timeline container
 * into an audio timestamp in seconds, clamped to [0, songDurationSeconds].
 */
export function viewportRatioToTime(
  ratio: number,
  viewport: TimelineViewport,
  songDurationSeconds: number
): number {
  const safeRatio = Number.isFinite(ratio) ? ratio : 0;
  const clampedRatio = Math.max(0, Math.min(1, safeRatio));
  const rawTime =
    viewport.startSeconds + clampedRatio * viewport.visibleDurationSeconds;
  return clampMarkerTime(rawTime, songDurationSeconds);
}

/**
 * Snaps a candidate timestamp in seconds to the nearest BeatGridPoint if within `maxSnapDistanceSeconds`.
 * Note: BeatGridPoints remain unconfirmed visual alignment references and are never auto-exported.
 */
export function snapTimeToBeatGrid(
  candidateSeconds: number,
  beatGrid: BeatGridPoint[],
  snapEnabled: boolean,
  songDurationSeconds: number,
  maxSnapDistanceSeconds: number = 0.18
): { timestampSeconds: number; snappedBeat: BeatGridPoint | null } {
  const clamped = clampMarkerTime(candidateSeconds, songDurationSeconds);
  if (!snapEnabled || beatGrid.length === 0) {
    return {
      timestampSeconds: clamped,
      snappedBeat: null,
    };
  }

  let closest: BeatGridPoint | null = null;
  let minDiff = Infinity;

  for (const gp of beatGrid) {
    const diff = Math.abs(gp.timestampSeconds - clamped);
    if (diff < minDiff) {
      minDiff = diff;
      closest = gp;
    }
  }

  if (closest && minDiff <= maxSnapDistanceSeconds) {
    return {
      timestampSeconds: clampMarkerTime(closest.timestampSeconds, songDurationSeconds),
      snappedBeat: closest,
    };
  }

  return {
    timestampSeconds: clamped,
    snappedBeat: null,
  };
}

/**
 * Nudges a marker timestamp by `deltaSeconds` (e.g., via Left/Right arrow keys on a focused marker handle),
 * clamping through `clampMarkerTime` so the marker always stays within [0, songDurationSeconds].
 */
export function nudgeMarkerTimestamp(
  currentSeconds: number,
  deltaSeconds: number,
  songDurationSeconds: number
): number {
  const safeCurrent = Number.isFinite(currentSeconds) ? currentSeconds : 0;
  const safeDelta = Number.isFinite(deltaSeconds) ? deltaSeconds : 0;
  return clampMarkerTime(safeCurrent + safeDelta, songDurationSeconds);
}

/**
 * Ensures a target timestamp (such as a nudged marker or jumped playhead) is visible
 * within the active viewport by panning the minimum required distance.
 */
export function ensureTimeVisibleInViewport(
  viewport: TimelineViewport,
  targetSeconds: number,
  songDurationSeconds: number
): TimelineViewport {
  if (!Number.isFinite(targetSeconds) || viewport.zoomFactor <= 1) {
    return viewport;
  }
  const endSeconds = viewport.startSeconds + viewport.visibleDurationSeconds;
  if (targetSeconds < viewport.startSeconds) {
    return panViewport(
      viewport,
      targetSeconds - viewport.startSeconds,
      songDurationSeconds
    );
  }
  if (targetSeconds > endSeconds) {
    return panViewport(
      viewport,
      targetSeconds - endSeconds,
      songDurationSeconds
    );
  }
  return viewport;
}

/** Inputs that take a click but no typing: shortcuts still work while one has focus. */
const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/** Keys that keep acting while held: moving by beats and zooming. */
const REPEATABLE_CODES = new Set(['ArrowLeft', 'ArrowRight', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'BracketRight', 'Slash']);

/** Whether `target` is somewhere the user types text, so letters, Space and Delete belong to it. */
export function isTextEntryTarget(
  target:
    | { tagName?: string; type?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown }
    | null
    | undefined
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUT_TYPES.has((target.type || 'text').toLowerCase());
  if (typeof target.closest === 'function' && target.closest('textarea, [contenteditable="true"], [contenteditable=""]')) return true;
  return false;
}

/**
 * Determines whether a global keyboard shortcut (such as Space or M) should be ignored.
 *
 * Only places where the user types text keep the keys. A checkbox, slider, select or button
 * that kept focus after a click does not: before, clicking a cue's checkbox or a fader left
 * every shortcut dead until the user clicked an empty spot. Held keys repeat only for
 * moving by beats and zooming; holding Space or M must not toggle or add cues again and again.
 */
export function shouldIgnoreGlobalShortcut(
  target:
    | {
        tagName?: string;
        type?: string;
        isContentEditable?: boolean;
        closest?: (selector: string) => unknown;
      }
    | null
    | undefined,
  keyCode?: string,
  isRepeat: boolean = false
): boolean {
  if (isRepeat && !(keyCode && REPEATABLE_CODES.has(keyCode))) return true;
  return isTextEntryTarget(target);
}

/**
 * Page-style follow during playback: when the playhead runs past `edge` of a zoomed view
 * it turns the page so the playhead sits at `lead` again. It only reacts to the playhead
 * crossing the edge from inside the view, so panning away while playing is respected.
 */
export function followPlayheadViewport(
  viewport: TimelineViewport,
  previousSeconds: number,
  currentSeconds: number,
  songDurationSeconds: number,
  edge = 0.9,
  lead = 0.1
): TimelineViewport | null {
  const visible = viewport.visibleDurationSeconds;
  if (!(visible > 0) || visible >= songDurationSeconds - 1e-3) return null;
  const turnAt = viewport.startSeconds + visible * edge;
  const wasInside = previousSeconds >= viewport.startSeconds && previousSeconds < turnAt;
  if (!wasInside || currentSeconds < turnAt) return null;
  const maxStart = Math.max(0, songDurationSeconds - visible);
  const startSeconds = Math.max(0, Math.min(maxStart, currentSeconds - visible * lead));
  if (Math.abs(startSeconds - viewport.startSeconds) < 1e-4) return null;
  return { ...viewport, startSeconds };
}


// Pointer navigation only. Explicit jumps to cues, sections and suggestions
// retain their exact timestamps, including pickups between beats.
export function snapPlayhead(time: number, grid: BeatGridPoint[], mode: 'off' | 'beat' | 'bar',
  duration: number, bypass = false): number {
  const targets = mode === 'bar' ? grid.filter(point => point.beat === 1) : grid;
  return snapTimeToBeatGrid(time, targets, mode !== 'off' && !bypass && grid.length > 1,
    duration, Infinity).timestampSeconds;
}
