import { useEffect, useRef, useState } from 'react';
import type { BeatGridPoint } from '../../types/cueforge';
import type { TimelineViewport } from '../../core/timelineNavigation';
import { firstPointAtOrAfter, formatRulerTime, gridDensity, isShownBar, timeLabelStep } from './rulerMath';

/**
 * The ruler above all lanes: bar numbers and beat ticks from the detected beat grid on top,
 * song time underneath. It uses the same x scale as the lanes, so every number sits on its line.
 */
export function BarRuler({ beatGrid, viewport }: { beatGrid: BeatGridPoint[]; viewport: TimelineViewport }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, dpr: 1 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setSize((prev) => {
      const next = { width: el.clientWidth, height: el.clientHeight, dpr: window.devicePixelRatio || 1 };
      return prev.width === next.width && prev.height === next.height && prev.dpr === next.dpr ? prev : next;
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const { width, height, dpr } = size;
    if (!canvas || width === 0 || height === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const start = viewport.startSeconds;
    const end = start + viewport.visibleDurationSeconds;
    const toX = (t: number) => ((t - start) / viewport.visibleDurationSeconds) * width;
    const mid = Math.round(height * 0.55);

    // Bars and beats (top part).
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const { barStep, showBeats } = gridDensity(beatGrid, viewport, width);
    for (let i = Math.max(0, firstPointAtOrAfter(beatGrid, start) - 1); i < beatGrid.length; i++) {
      const point = beatGrid[i];
      if (point.timestampSeconds > end) break;
      const x = Math.round(toX(point.timestampSeconds)) + 0.5;
      if (isShownBar(point, barStep)) {
        ctx.fillStyle = 'rgba(232, 234, 238, 0.55)';
        ctx.fillRect(x - 0.5, 0, 1, mid);
        ctx.fillStyle = '#e8eaee';
        ctx.fillText(String(point.bar), x + 4, 3);
      } else if (showBeats || point.beat === 1) {
        ctx.fillStyle = point.beat === 1 ? 'rgba(232, 234, 238, 0.35)' : 'rgba(232, 234, 238, 0.2)';
        const tick = point.beat === 1 ? 9 : 5;
        ctx.fillRect(x - 0.5, mid - tick, 1, tick);
      }
    }

    // Song time (bottom part).
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, mid, width, 1);
    const step = timeLabelStep(viewport, width);
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    for (let t = Math.ceil(start / step) * step; t <= end; t += step) {
      const x = Math.round(toX(t)) + 0.5;
      ctx.fillStyle = 'rgba(160, 166, 178, 0.5)';
      ctx.fillRect(x - 0.5, height - 4, 1, 4);
      ctx.fillStyle = 'rgba(160, 166, 178, 0.85)';
      ctx.fillText(formatRulerTime(t, step), x + 3, mid + (height - mid) / 2);
    }
  }, [size, beatGrid, viewport]);

  return (
    <div ref={wrapRef} className="bar-ruler" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
