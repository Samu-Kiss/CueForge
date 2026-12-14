import { BeatGridPoint } from '../../types/cueforge';
import { WaveformDetail, waveformRange } from '../../core/waveformDetail';
import { TimelineViewport, timeToViewportPercent } from '../../core/timelineNavigation';

/**
 * Draws a single waveform lane (used for master composite and multitrack stem lanes).
 */
export function drawWaveformLane({
  ctx,
  width,
  height,
  peaks,
  stemColor,
  viewport,
  songDurationSeconds,
  playheadSeconds,
  beatGrid,
  showBeatGridOverlay,
  snappedBeatId,
  showTimeRuler,
  detail,
}: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  peaks: number[];
  stemColor?: string;
  viewport: TimelineViewport;
  songDurationSeconds: number;
  playheadSeconds: number;
  beatGrid: BeatGridPoint[];
  showBeatGridOverlay: boolean;
  snappedBeatId?: string;
  showTimeRuler?: boolean;
  detail?: WaveformDetail;
}) {
  ctx.clearRect(0, 0, width, height);

  // 1. Draw Beat Grid lines (if enabled)
  if (showBeatGridOverlay && songDurationSeconds > 0) {
    for (const gp of beatGrid) {
      const pct = timeToViewportPercent(gp.timestampSeconds, viewport);
      if (pct === null) continue;
      const x = (pct / 100) * width;
      const isSnappedTarget = snappedBeatId === gp.id;

      ctx.beginPath();
      if (isSnappedTarget) {
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.95)';
        ctx.lineWidth = 2;
      } else {
        ctx.strokeStyle =
          gp.beat === 1 ? 'rgba(245, 158, 11, 0.38)' : 'rgba(148, 163, 184, 0.09)';
        ctx.lineWidth = gp.beat === 1 ? 1.2 : 0.5;
      }
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }

  // 2. Draw Center Zero Line
  const midY = height / 2;
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.moveTo(0, midY);
  ctx.lineTo(width, midY);
  ctx.stroke();

  // One min/max column per screen pixel, derived from original audio at the current zoom.
  if (songDurationSeconds > 0) {
    for (let x = 0; x < Math.ceil(width); x++) {
      const start = viewport.startSeconds + x / width * viewport.visibleDurationSeconds;
      const end = viewport.startSeconds + (x + 1) / width * viewport.visibleDurationSeconds;
      let low = 0, high = 0;
      if (detail) {
        [low, high] = waveformRange(detail, start * detail.sampleRate, end * detail.sampleRate);
      } else if (peaks.length) {
        // Legacy projects without audio can only display their saved overview.
        const first = Math.max(0, Math.floor(start / songDurationSeconds * peaks.length));
        const last = Math.min(peaks.length, Math.max(first + 1, Math.ceil(end / songDurationSeconds * peaks.length)));
        for (let i = first; i < last; i++) high = Math.max(high, peaks[i]);
        low = -high;
      }
      ctx.fillStyle = stemColor
        ? (start <= playheadSeconds ? stemColor : stemColor + 'aa')
        : (start <= playheadSeconds ? '#b8d6ff' : '#6da7d0');
      const scale = height * 0.40;
      const top = midY - Math.min(1, high) * scale;
      const bottom = midY - Math.max(-1, low) * scale;
      ctx.fillRect(x, top, 1, Math.max(0.5, bottom - top));
    }
  }

  // 4. Subtle Viewport Time Ruler along bottom edge (if showTimeRuler)
  if (showTimeRuler) {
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
}
