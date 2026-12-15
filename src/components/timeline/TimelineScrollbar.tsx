import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { TimelineViewport } from '../../core/timelineNavigation';

const clampStart = (start: number, viewport: TimelineViewport, duration: number) =>
  Math.max(0, Math.min(Math.max(0, duration - viewport.visibleDurationSeconds), start));

/**
 * Horizontal scrollbar under the lanes. The thumb is the visible part of the song: drag it to
 * scroll, click the track to jump there. Hidden when the whole song fits.
 */
export function TimelineScrollbar({ viewport, songDurationSeconds, setViewport }: {
  viewport: TimelineViewport;
  songDurationSeconds: number;
  setViewport: Dispatch<SetStateAction<TimelineViewport>>;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; start: number } | null>(null);
  if (songDurationSeconds <= 0 || viewport.visibleDurationSeconds >= songDurationSeconds - 1e-6) {
    return <div className="daw-scrollbar is-idle" aria-hidden="true" />;
  }
  const left = (viewport.startSeconds / songDurationSeconds) * 100;
  const width = (viewport.visibleDurationSeconds / songDurationSeconds) * 100;
  const moveTo = (start: number) => setViewport((prev) => ({ ...prev, startSeconds: clampStart(start, prev, songDurationSeconds) }));

  return (
    <div className="daw-scrollbar">
      <div ref={trackRef} className="daw-scrollbar-track"
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const centre = ((e.clientX - rect.left) / Math.max(1, rect.width)) * songDurationSeconds;
          moveTo(centre - viewport.visibleDurationSeconds / 2);
        }}>
        <div className="daw-scrollbar-thumb" role="scrollbar" aria-orientation="horizontal" aria-label="Scroll the timeline"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left)} tabIndex={0}
          style={{ left: `${left}%`, width: `${width}%` }}
          onKeyDown={(e) => {
            const step = viewport.visibleDurationSeconds * (e.shiftKey ? 0.5 : 0.1);
            if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); moveTo(viewport.startSeconds - step); }
            if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); moveTo(viewport.startSeconds + step); }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, start: viewport.startSeconds };
          }}
          onPointerMove={(e) => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const trackWidth = trackRef.current?.clientWidth ?? 1;
            moveTo(drag.current.start + ((e.clientX - drag.current.x) / Math.max(1, trackWidth)) * songDurationSeconds);
          }}
          onLostPointerCapture={() => { drag.current = null; }} />
      </div>
    </div>
  );
}
