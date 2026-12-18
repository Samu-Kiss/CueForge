import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { cueNameFromSuggestion, type TransientCandidate } from '../../core/multiBandAnalysis';
import { TimelineViewport, timeToViewportPercent } from '../../core/timelineNavigation';

export type { SongSection as TimelineSection } from '../../core/sectionColors';
import type { SongSection as TimelineSection } from '../../core/sectionColors';

import { SECTION_COLORS, sectionColor } from '../../core/sectionColors';

/** Names offered when renaming a section by hand. */
export const SECTION_NAMES = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Hook', 'Build', 'Drop', 'Breakdown', 'Bridge', 'Instrumental', 'Solo', 'Outro'];

/** Stable key of a section across re-analyses: its start in milliseconds. */
export const sectionKey = (start: number) => Math.round(start * 1000);

const clampPct = (t: number, viewport: TimelineViewport) => {
  const pct = ((t - viewport.startSeconds) / Math.max(1e-6, viewport.visibleDurationSeconds)) * 100;
  return Math.max(0, Math.min(100, pct));
};

/**
 * Analysis results drawn on the timeline: a strip of section bands and dashed "ghost" pins for
 * suggested cues that can be confirmed or dismissed in place. Ghost pins are not cues until
 * confirmed, so they never reach the export.
 */
export function SuggestionLayer({ sections, suggestions, viewport, onConfirm, onDismiss, onSeek, onRename, onSelectCues, onDeleteCues, onRemoveSection, onClearSections, onMoveBoundary, snapTime }: {
  sections: TimelineSection[];
  suggestions: TransientCandidate[];
  viewport: TimelineViewport;
  onConfirm: (id: string) => void;
  onDismiss: (id: string) => void;
  onSeek: (seconds: number) => void;
  onRename: (start: number, label: string) => void;
  onSelectCues?: (start: number, end: number) => void;
  onDeleteCues?: (start: number, end: number) => void;
  onRemoveSection?: (start: number) => void;
  onClearSections?: () => void;
  /** Move the boundary that starts the section at `start` (the previous section ends there too). */
  onMoveBoundary?: (start: number, to: number) => void;
  /** Snap a time to the grid while dragging a boundary. */
  snapTime?: (seconds: number) => number;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ start: number; to: number; min: number; max: number } | null>(null);
  const timeAt = (clientX: number) => {
    const rect = stripRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return viewport.startSeconds + ((clientX - rect.left) / Math.max(1, rect.width)) * viewport.visibleDurationSeconds;
  };
  const shown = drag
    ? sections.map((s) => (s.start === drag.start ? { ...s, start: drag.to } : s.end === drag.start ? { ...s, end: drag.to } : s))
    : sections;
  const end = viewport.startSeconds + viewport.visibleDurationSeconds;
  const [editing, setEditing] = useState<TimelineSection | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing) return;
    (menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? menuRef.current)?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' || e.code === 'Space' : !menuRef.current?.contains(e.target as Node)) setEditing(null);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('pointerdown', close);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('pointerdown', close); };
  }, [editing]);
  const rename = (label: string) => {
    if (editing && label !== editing.label) onRename(editing.start, label);
    setEditing(null);
  };
  return (
    <>
      {sections.length > 0 && (
        <div ref={stripRef} className="section-strip" aria-label="Detected song sections">
          {shown.map((s, index) => ({ s, index, base: sections[index] })).filter(({ s }) => s.end > viewport.startSeconds && s.start < end && s.label !== 'Silence').map(({ s, index, base }) => {
            const left = clampPct(s.start, viewport);
            const width = clampPct(s.end, viewport) - left;
            return (
              <button key={`${index}-${base.label}`} type="button" className="section-band"
                style={{ left: `${left}%`, width: `${width}%`, ['--band' as string]: sectionColor(s.label) }}
                title={`${s.label}: ${s.start.toFixed(1)}–${s.end.toFixed(1)} s. Click to jump there and rename it.`}
                aria-haspopup="menu" aria-expanded={editing?.start === s.start}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onSeek(s.start); setEditing(s); }}>
                <span>{s.label}</span>
                {onMoveBoundary && sections.some((p) => Math.abs(p.end - base.start) < 1e-6) && (
                  <span className="section-edge" role="separator" aria-orientation="vertical"
                    aria-label={`Start of ${s.label}. Drag, or use the arrow keys, to move it`} tabIndex={0}
                    aria-valuenow={Number(s.start.toFixed(2))}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                      e.preventDefault(); e.stopPropagation();
                      const prev = sections.find((p) => Math.abs(p.end - base.start) < 1e-6)!;
                      const step = e.shiftKey ? 1 : 0.1;
                      const to = Math.min(base.end - 0.1, Math.max(prev.start + 0.1, base.start + (e.key === 'ArrowRight' ? step : -step)));
                      onMoveBoundary(base.start, snapTime ? snapTime(to) : to);
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation(); e.preventDefault();
                      const prev = sections.find((p) => Math.abs(p.end - base.start) < 1e-6)!;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ start: base.start, to: base.start, min: prev.start + 0.1, max: base.end - 0.1 });
                    }}
                    onPointerMove={(e) => {
                      if (!drag || drag.start !== base.start) return;
                      const raw = Math.min(drag.max, Math.max(drag.min, timeAt(e.clientX)));
                      const to = snapTime ? Math.min(drag.max, Math.max(drag.min, snapTime(raw))) : raw;
                      setDrag({ ...drag, to });
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      if (drag && drag.start === base.start && Math.abs(drag.to - drag.start) > 1e-3) onMoveBoundary(drag.start, drag.to);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)} />
                )}
              </button>
            );
          })}
        </div>
      )}
      {editing && (
        <div ref={menuRef} className="section-menu" role="menu" tabIndex={-1} aria-label={`Rename section at ${editing.start.toFixed(1)} s`}
          style={{ left: `${Math.min(clampPct(editing.start, viewport), 70)}%` }}
          onClick={(e) => e.stopPropagation()}>
          <p className="section-menu-title">What is this part?</p>
          <div className="section-menu-grid">
            {SECTION_NAMES.map((name) => (
              <button key={name} type="button" role="menuitemradio" aria-checked={name === editing.label}
                className={name === editing.label ? 'is-current' : undefined}
                style={{ ['--band' as string]: SECTION_COLORS[name] }}
                onClick={() => rename(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="section-menu-actions">
            {onSelectCues && <button type="button" role="menuitem" onClick={() => { onSelectCues(editing.start, editing.end); setEditing(null); }}>Select cues in this section</button>}
            {onDeleteCues && <button type="button" role="menuitem" className="is-danger" onClick={() => { onDeleteCues(editing.start, editing.end); setEditing(null); }}>Delete cues in this section</button>}
            {onRemoveSection && <button type="button" role="menuitem" className="is-danger" onClick={() => { onRemoveSection(editing.start); setEditing(null); }}>Remove this section</button>}
            {onClearSections && <button type="button" role="menuitem" className="is-danger" onClick={() => { onClearSections(); setEditing(null); }}>Remove all sections</button>}
          </div>
        </div>
      )}
      {suggestions.map((c) => {
        const pct = timeToViewportPercent(c.timestampSeconds, viewport);
        if (pct === null) return null;
        const label = cueNameFromSuggestion(c.suggestedLabel, c.suggestedCategory !== 'Structure');
        return (
          <div key={c.id} className="ghost-pin" style={{ left: `${pct}%` }} onClick={(e) => e.stopPropagation()}>
            <div className="ghost-pin-flag" title={c.explanation ?? label}>
              <button type="button" className="ghost-pin-label" onClick={() => onSeek(c.timestampSeconds)}
                aria-label={`Suggested ${label} at ${c.timestampSeconds.toFixed(2)} seconds. Jump there.`}>
                {label}
              </button>
              <button type="button" className="ghost-pin-action is-confirm" onClick={() => onConfirm(c.id)} aria-label={`Confirm ${label} as a cue`} title="Confirm as cue">
                <Check size={12} aria-hidden="true" />
              </button>
              <button type="button" className="ghost-pin-action is-dismiss" onClick={() => onDismiss(c.id)} aria-label={`Dismiss ${label}`} title="Dismiss">
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
