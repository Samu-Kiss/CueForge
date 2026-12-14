import { useEffect, useRef, useState, type RefObject } from 'react';
import { BeatGridPoint } from '../../types/cueforge';
import { WaveformDetail } from '../../core/waveformDetail';
import { TimelineViewport } from '../../core/timelineNavigation';
import { usePlayheadEffect } from '../playback/PlayheadContext';
import { computeWaveformColumns, drawLaneBackground, drawTimeRuler, paintWaveformColumns } from './drawWaveformLane';

/** Keeps the canvas backing store matched to its CSS size and returns that size. */
function useCanvasSize(ref: RefObject<HTMLElement>) {
  const [size, setSize] = useState({ width: 0, height: 0, dpr: 1 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = { width: el.clientWidth, height: el.clientHeight, dpr: window.devicePixelRatio || 1 };
      setSize((prev) => (prev.width === next.width && prev.height === next.height && prev.dpr === next.dpr ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function prepare(canvas: HTMLCanvasElement | null, width: number, height: number, dpr: number) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  // Resizing the backing store reallocates it, so only do it when the size really changed.
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

/**
 * One waveform lane (full mix or a stem). The waveform is painted twice, dim and bright,
 * into two stacked canvases. Playback only moves a clip-path on the bright one, so the
 * "already played" highlight follows the playhead without redrawing anything.
 */
export function WaveformLaneCanvas({
  peaks,
  detail,
  color,
  playedColor,
  viewport,
  songDurationSeconds,
  beatGrid,
  showBeatGridOverlay,
  snappedBeatId,
  showTimeRuler,
  className,
}: {
  peaks: number[];
  detail?: WaveformDetail;
  color: string;
  playedColor: string;
  viewport: TimelineViewport;
  songDurationSeconds: number;
  beatGrid: BeatGridPoint[];
  showBeatGridOverlay: boolean;
  snappedBeatId?: string;
  showTimeRuler?: boolean;
  className?: string;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const playedRef = useRef<HTMLCanvasElement | null>(null);
  const { width, height, dpr } = useCanvasSize(wrapperRef);

  useEffect(() => {
    if (width === 0 || height === 0) return;
    const base = prepare(baseRef.current, width, height, dpr);
    const played = prepare(playedRef.current, width, height, dpr);
    if (!base || !played) return;
    drawLaneBackground({ ctx: base, width, height, viewport, songDurationSeconds, beatGrid, showBeatGridOverlay, snappedBeatId });
    const columns = computeWaveformColumns(width, viewport, songDurationSeconds, detail, peaks);
    paintWaveformColumns(base, columns, height, color);
    paintWaveformColumns(played, columns, height, playedColor);
    if (showTimeRuler) drawTimeRuler(base, width, height, viewport);
  }, [width, height, dpr, peaks, detail, color, playedColor, viewport, songDurationSeconds, beatGrid, showBeatGridOverlay, snappedBeatId, showTimeRuler]);

  // Reveal trick: the mask slides left and the bright canvas slides right by the same amount,
  // so only two compositor transforms change per frame (no repaint, no layout).
  const maskRef = useRef<HTMLDivElement | null>(null);
  usePlayheadEffect((seconds) => {
    const mask = maskRef.current;
    const played = playedRef.current;
    if (!mask || !played) return;
    const ratio = viewport.visibleDurationSeconds > 0 ? (seconds - viewport.startSeconds) / viewport.visibleDurationSeconds : 0;
    const hiddenPx = (1 - Math.max(0, Math.min(1, ratio))) * width;
    mask.style.transform = `translate3d(${(-hiddenPx).toFixed(2)}px, 0, 0)`;
    played.style.transform = `translate3d(${hiddenPx.toFixed(2)}px, 0, 0)`;
  });

  return (
    <div ref={wrapperRef} className={`waveform-lane ${className ?? ''}`}>
      <canvas ref={baseRef} className="waveform-lane-layer" />
      <div ref={maskRef} className="waveform-lane-mask">
        <canvas ref={playedRef} className="waveform-lane-layer waveform-lane-played" />
      </div>
    </div>
  );
}
