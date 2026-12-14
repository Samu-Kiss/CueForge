import React, { useEffect, useRef } from 'react';
import { useCanvasResize } from './useCanvasResize';

export function StemCanvasWaveform({
  peaks,
  color,
  playheadFraction,
  onSeekFraction,
}: {
  peaks: number[];
  color: string;
  playheadFraction: number;
  onSeekFraction: (fraction: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRevision = useCanvasResize(canvasRef);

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
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      const barH = Math.max(2, p * height * 0.9);
      const x = i * barWidth;
      const y = (height - barH) / 2;
      ctx.fillRect(x, y, Math.max(1, barWidth - 0.4), barH);
    }

    if (playheadFraction >= 0 && playheadFraction <= 1) {
      const px = playheadFraction * width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2, height);
    }
  }, [peaks, color, playheadFraction, canvasRevision]);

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
    </div>
  );
}
