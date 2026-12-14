import type { Dispatch, SetStateAction } from 'react';
import { ChevronLeft, ChevronRight, Layers, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { ExportConfiguration } from '../../types/cueforge';
import { AudioStem } from '../../core/stemManager';
import { TimelineViewport, panViewport } from '../../core/timelineNavigation';

export interface TimelineNavBarProps {
  config: ExportConfiguration;
  handlePan: (deltaSeconds: number) => void;
  handleZoom: (targetZoom: number, anchorSeconds?: number) => void;
  maxPanStart: number;
  multitrackView: boolean;
  setMultitrackView: Dispatch<SetStateAction<boolean>>;
  setViewport: Dispatch<SetStateAction<TimelineViewport>>;
  stems: AudioStem[];
  viewport: TimelineViewport;
}

export function TimelineNavBar({ config, handlePan, handleZoom, maxPanStart, multitrackView, setMultitrackView, setViewport, stems, viewport }: TimelineNavBarProps) {
  return (
    <>
    {/* Zoom & Pan Navigation Bar + Keyboard Shortcuts Legend */}
    <div className="timeline-nav-bar" aria-label="Timeline Zoom, Pan, and Shortcuts">
      <div className="zoom-controls-group">
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => handleZoom(viewport.zoomFactor / 1.5)}
          disabled={viewport.zoomFactor <= 1}
          title="Zoom Out"
        >
          <ZoomOut size={13} />
        </button>
        {([1, 2, 4, 8, 16] as const).map((zf) => (
          <button
            key={zf}
            type="button"
            className={`btn btn-sm ${Math.abs(viewport.zoomFactor - zf) < 0.1 ? 'btn-primary' : ''}`}
            onClick={() => handleZoom(zf)}
          >
            {zf}x
          </button>
        ))}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => handleZoom(viewport.zoomFactor * 1.5)}
          disabled={viewport.zoomFactor >= 256}
          title="Zoom In (Anchored at Playhead)"
        >
          <ZoomIn size={13} />
        </button>

        <span style={{ color: 'var(--border-subtle)', margin: '0 0.15rem' }}>|</span>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => handlePan(-viewport.visibleDurationSeconds * 0.25)}
          disabled={viewport.startSeconds <= 0}
          title="Pan Left"
        >
          <ChevronLeft size={13} />
          Pan
        </button>
        <input
          type="range"
          aria-label="Timeline horizontal pan position"
          className="pan-slider"
          min={0}
          max={Math.max(0.01, maxPanStart)}
          step={0.05}
          disabled={viewport.zoomFactor <= 1}
          value={Math.min(viewport.startSeconds, maxPanStart)}
          onChange={(e) => {
            const targetStart = Number(e.target.value);
            setViewport((prev) =>
              panViewport(prev, targetStart - prev.startSeconds, config.songDurationSeconds)
            );
          }}
        />
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => handlePan(viewport.visibleDurationSeconds * 0.25)}
          disabled={viewport.startSeconds >= maxPanStart - 0.001}
          title="Pan Right"
        >
          Pan
          <ChevronRight size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => handleZoom(1, 0)}
          disabled={viewport.zoomFactor === 1}
          title="Reset Zoom to Full Song (1x)"
        >
          <Maximize2 size={12} />
          Fit
        </button>

        {stems.length > 0 && (
          <button
            type="button"
            className={`btn btn-sm ${multitrackView ? 'btn-accent' : ''}`}
            onClick={() => setMultitrackView((v) => !v)}
            title="Toggle between Multitrack Stems view and Master composite mix"
          >
            <Layers size={12} />
            Lanes ({stems.length}): {multitrackView ? 'ON' : 'OFF'}
          </button>
        )}

        <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.25rem' }}>
          Window: {viewport.startSeconds.toFixed(1)}s–
          {(viewport.startSeconds + viewport.visibleDurationSeconds).toFixed(1)}s /{' '}
          {config.songDurationSeconds.toFixed(1)}s ({viewport.zoomFactor}x)
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
        <span className="shortcut-pill">
          <kbd>Space</kbd> Play / Pause
        </span>
        <span className="shortcut-pill">
          <kbd>M</kbd> Drop Marker @ Playhead
        </span>
        <span className="shortcut-pill">
          <kbd>Drag</kbd> / <kbd>←</kbd> <kbd>→</kbd> Move Marker
        </span>
      </div>
    </div>
    </>
  );
}
