import { useEffect, useRef } from 'react';
import { BeatGridPoint } from '../../types/cueforge';
import { AudioStem } from '../../core/stemManager';
import { detailFromBuffer } from '../../core/waveformDetail';
import { TimelineViewport } from '../../core/timelineNavigation';
import { useCanvasResize } from './useCanvasResize';
import { drawWaveformLane } from './drawWaveformLane';

/**
 * Renders an individual stem track lane canvas in the multitrack timeline.
 */
export function MultitrackLaneCanvas({
  stem,
  viewport,
  songDurationSeconds,
  playheadSeconds,
  beatGrid,
  showBeatGridOverlay,
  snappedBeatId,
  isLast,
}: {
  stem: AudioStem;
  viewport: TimelineViewport;
  songDurationSeconds: number;
  playheadSeconds: number;
  beatGrid: BeatGridPoint[];
  showBeatGridOverlay: boolean;
  snappedBeatId?: string;
  isLast: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRevision = useCanvasResize(canvasRef);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    drawWaveformLane({
      ctx,
      width,
      height,
      peaks: stem.waveformPeaks,
      detail: stem.audioBuffer ? detailFromBuffer(stem.audioBuffer) : undefined,
      stemColor: stem.color,
      viewport,
      songDurationSeconds,
      playheadSeconds,
      beatGrid,
      showBeatGridOverlay,
      snappedBeatId,
      showTimeRuler: isLast,
    });
  }, [
    canvasRevision,
    stem.waveformPeaks,
    stem.audioBuffer,
    stem.color,
    viewport,
    songDurationSeconds,
    playheadSeconds,
    beatGrid,
    showBeatGridOverlay,
    snappedBeatId,
    isLast,
  ]);

  return <canvas ref={canvasRef} className="multitrack-lane-canvas" />;
}
