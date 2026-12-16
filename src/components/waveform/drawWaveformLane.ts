import { BeatGridPoint } from '../../types/cueforge';
import { WaveformDetail, waveformRange } from '../../core/waveformDetail';
import { TimelineViewport, timeToViewportPercent } from '../../core/timelineNavigation';
import { firstPointAtOrAfter, gridDensity, isShownBar } from '../timeline/rulerMath';

/** One min/max pair per screen pixel column, in the -1..1 sample range. */
export interface WaveformColumns {
  low: Float32Array;
  high: Float32Array;
}

/** Computes the waveform once per redraw; both the dim and the played layer paint from it. */
export function computeWaveformColumns(
  width: number,
  viewport: TimelineViewport,
  songDurationSeconds: number,
  detail: WaveformDetail | undefined,
  peaks: number[]
): WaveformColumns {
  const columns = Math.max(0, Math.ceil(width));
  const low = new Float32Array(columns);
  const high = new Float32Array(columns);
  if (songDurationSeconds <= 0 || width <= 0) return { low, high };
  for (let x = 0; x < columns; x++) {
    const start = viewport.startSeconds + (x / width) * viewport.visibleDurationSeconds;
    const end = viewport.startSeconds + ((x + 1) / width) * viewport.visibleDurationSeconds;
    if (detail) {
      const [lo, hi] = waveformRange(detail, start * detail.sampleRate, end * detail.sampleRate);
      low[x] = lo;
      high[x] = hi;
    } else if (peaks.length) {
      // Legacy projects without audio can only display their saved overview.
      const first = Math.max(0, Math.floor((start / songDurationSeconds) * peaks.length));
      const last = Math.min(peaks.length, Math.max(first + 1, Math.ceil((end / songDurationSeconds) * peaks.length)));
      let peak = 0;
      for (let i = first; i < last; i++) peak = Math.max(peak, peaks[i]);
      low[x] = -peak;
      high[x] = peak;
    }
  }
  return { low, high };
}

/** Paints all columns as one path (a single fill call instead of one per pixel). */
export function paintWaveformColumns(
  ctx: CanvasRenderingContext2D,
  columns: WaveformColumns,
  height: number,
  color: string
): void {
  const midY = height / 2;
  const scale = height * 0.4;
  ctx.beginPath();
  for (let x = 0; x < columns.low.length; x++) {
    const top = midY - Math.min(1, columns.high[x]) * scale;
    const bottom = midY - Math.max(-1, columns.low[x]) * scale;
    ctx.rect(x, top, 1, Math.max(0.5, bottom - top));
  }
  ctx.fillStyle = color;
  ctx.fill();
}

/** Beat grid, zero line and (optionally) the time ruler: everything under the waveform. */
export function drawLaneBackground({
  ctx,
  width,
  height,
  viewport,
  songDurationSeconds,
  beatGrid,
  showBeatGridOverlay,
  snappedBeatId,
}: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  viewport: TimelineViewport;
  songDurationSeconds: number;
  beatGrid: BeatGridPoint[];
  showBeatGridOverlay: boolean;
  snappedBeatId?: string;
}): void {
  if (showBeatGridOverlay && songDurationSeconds > 0) {
    // Same density rules as the bar ruler, so the lines under the waveform match its numbers.
    const { barStep, showBeats } = gridDensity(beatGrid, viewport, width);
    const end = viewport.startSeconds + viewport.visibleDurationSeconds;
    for (let i = Math.max(0, firstPointAtOrAfter(beatGrid, viewport.startSeconds)); i < beatGrid.length; i++) {
      const gp = beatGrid[i];
      if (gp.timestampSeconds > end) break;
      const pct = timeToViewportPercent(gp.timestampSeconds, viewport);
      if (pct === null) continue;
      const x = Math.round((pct / 100) * width) + 0.5;
      const isSnappedTarget = snappedBeatId === gp.id;
      const isBar = isShownBar(gp, barStep);
      if (!isSnappedTarget && !isBar && !(showBeats || gp.beat === 1)) continue;
      ctx.beginPath();
      if (isSnappedTarget) {
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.95)';
        ctx.lineWidth = 2;
      } else if (isBar) {
        ctx.strokeStyle = 'rgba(232, 234, 238, 0.16)';
        ctx.lineWidth = 1;
      } else {
        ctx.strokeStyle = gp.beat === 1 ? 'rgba(232, 234, 238, 0.09)' : 'rgba(232, 234, 238, 0.045)';
        ctx.lineWidth = 1;
      }
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }

  const midY = height / 2;
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.moveTo(0, midY);
  ctx.lineTo(width, midY);
  ctx.stroke();
}

export function drawTimeRuler(ctx: CanvasRenderingContext2D, width: number, height: number, viewport: TimelineViewport): void {
  const tickCount = 6;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.font = '10px JetBrains Mono, Consolas, monospace';
  for (let t = 0; t <= tickCount; t++) {
    const ratio = t / tickCount;
    const tickSec = viewport.startSeconds + ratio * viewport.visibleDurationSeconds;
    const x = ratio * width;
    ctx.fillRect(x, height - 6, 1, 6);
    if (t < tickCount) {
      ctx.fillText(`${tickSec.toFixed(viewport.visibleDurationSeconds < 10 ? 3 : 1)}s`, x + 4, height - 4);
    }
  }
}
