import React, { useEffect, useMemo, useRef } from 'react';
import { useCanvasResize } from './useCanvasResize';
import { PlayheadCursor } from '../playback/PlayheadCursor';

export function StemCanvasWaveform({
  peaks,
  color,
  songDurationSeconds,
  onSeekFraction,
}: {
  peaks: number[];
  color: string;
  songDurationSeconds: number;
  onSeekFraction: (fraction: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRevision = useCanvasResize(canvasRef);
  const fullSong = useMemo(
    () => ({ startSeconds: 0, visibleDurationSeconds: songDurationSeconds, zoomFactor: 1 }),
    [songDurationSeconds]
  );

  // The waveform is static; the playhead is a separate layer that moves on its own.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    if (peaks.length === 0) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, height / 2 - 1, width, 2);
      return;
    }

    const barWidth = width / peaks.length;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(2, peaks[i] * height * 0.9);
      ctx.rect(i * barWidth, (height - barH) / 2, Math.max(1, barWidth - 0.4), barH);
    }
    ctx.fill();
  }, [peaks, color, canvasRevision]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekFraction(frac);
  };

  return (
    <div className="stem-waveform-box">
      <canvas
        ref={canvasRef}
        width={800}
        height={56}
        onClick={handleClick}
        title="Click to jump playhead to this position"
      />
      <PlayheadCursor viewport={fullSong} />
    </div>
  );
}
