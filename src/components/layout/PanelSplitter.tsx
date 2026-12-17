import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'cueforge.timelineHeight';
export const MIN_TIMELINE_HEIGHT = 220;

/** Default: a little over half the window, so the tracks get the room. */
const defaultHeight = () => Math.round(Math.max(MIN_TIMELINE_HEIGHT, (typeof window === 'undefined' ? 800 : window.innerHeight) * 0.56));

export function readTimelineHeight(): number {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= MIN_TIMELINE_HEIGHT) return saved;
  } catch { /* storage blocked: use the default */ }
  return defaultHeight();
}

const maxHeight = () => Math.max(MIN_TIMELINE_HEIGHT, window.innerHeight - 300);

/**
 * The bar between the timeline and the step panel. Drag it (or use the arrow keys) to give the
 * tracks more or less height; double-click to go back to the default. The height is remembered.
 */
export function useTimelineHeight() {
  const [preferred, setPreferred] = useState(readTimelineHeight);
  const [limit, setLimit] = useState(maxHeight);
  useEffect(() => {
    const resize = () => setLimit(maxHeight());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return [Math.min(preferred, limit), setPreferred] as const;
}

export function PanelSplitter({ height, onChange }: { height: number; onChange: (height: number) => void }) {
  const drag = useRef<{ y: number; height: number } | null>(null);
  const set = (next: number) => {
    const clamped = Math.round(Math.max(MIN_TIMELINE_HEIGHT, Math.min(maxHeight(), next)));
    onChange(clamped);
    try { localStorage.setItem(STORAGE_KEY, String(clamped)); } catch { /* not remembered */ }
  };
  return (
    <div className="panel-splitter" role="separator" aria-orientation="horizontal" aria-label="Resize timeline"
      aria-valuemin={MIN_TIMELINE_HEIGHT} aria-valuemax={maxHeight()} aria-valuenow={height} tabIndex={0}
      title="Drag to resize the timeline · double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, height };
        document.body.classList.add('is-resizing');
      }}
      onPointerMove={(e) => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        set(drag.current.height + (e.clientY - drag.current.y));
      }}
      onLostPointerCapture={() => { drag.current = null; document.body.classList.remove('is-resizing'); }}
      onDoubleClick={() => set(defaultHeight())}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 80 : 24;
        if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); set(height - step); }
        if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); set(height + step); }
      }}>
      <span className="panel-splitter-grip" aria-hidden="true" />
    </div>
  );
}
