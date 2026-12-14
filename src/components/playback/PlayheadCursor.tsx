import { useEffect, useRef } from 'react';
import { TimelineViewport } from '../../core/timelineNavigation';
import { usePlayheadEffect } from './PlayheadContext';

/**
 * The red playhead line. It is positioned with a GPU transform straight from the
 * playhead store, so it glides every frame without re-rendering React.
 */
export function PlayheadCursor({ viewport, className = 'playhead-line' }: { viewport: TimelineViewport; className?: string }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const widthRef = useRef(0);
  const lastSecondsRef = useRef(0);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const place = (seconds: number) => {
    lastSecondsRef.current = seconds;
    const line = lineRef.current;
    if (!line) return;
    const viewport = viewportRef.current;
    const ratio = viewport.visibleDurationSeconds > 0 ? (seconds - viewport.startSeconds) / viewport.visibleDurationSeconds : -1;
    if (ratio < 0 || ratio > 1) {
      line.style.visibility = 'hidden';
      return;
    }
    line.style.visibility = 'visible';
    line.style.transform = `translate3d(${(ratio * widthRef.current).toFixed(2)}px, 0, 0)`;
  };

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      widthRef.current = track.clientWidth;
      place(lastSecondsRef.current);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  usePlayheadEffect(place);

  return (
    <div ref={trackRef} className="playhead-track" aria-hidden="true">
      <div ref={lineRef} className={className} />
    </div>
  );
}
