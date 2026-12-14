import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { TransientCandidate } from '../../core/multiBandAnalysis';
import { TimelineViewport, timeToViewportPercent } from '../../core/timelineNavigation';

export interface TimelineSection { start: number; end: number; label: string }

const SECTION_COLORS: Record<string, string> = {
  Intro: '#64748b', Verse: '#3b82f6', 'Pre-Chorus': '#06b6d4', Chorus: '#f59e0b', Hook: '#eab308',
  Bridge: '#a855f7', Build: '#f97316', Drop: '#ef4444', Breakdown: '#14b8a6',
  Instrumental: '#10b981', Solo: '#ec4899', Outro: '#64748b', Silence: '#334155',
};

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
export function SuggestionLayer({ sections, suggestions, viewport, onConfirm, onDismiss, onSeek, onRename }: {
  sections: TimelineSection[];
  suggestions: TransientCandidate[];
  viewport: TimelineViewport;
  onConfirm: (id: string) => void;
  onDismiss: (id: string) => void;
  onSeek: (seconds: number) => void;
  onRename: (start: number, label: string) => void;
}) {
  const end = viewport.startSeconds + viewport.visibleDurationSeconds;
  const [editing, setEditing] = useState<TimelineSection | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"], button')?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setEditing(null);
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
        <div className="section-strip" aria-label="Detected song sections">
          {sections.filter((s) => s.end > viewport.startSeconds && s.start < end && s.label !== 'Silence').map((s) => {
            const left = clampPct(s.start, viewport);
            const width = clampPct(s.end, viewport) - left;
            return (
              <button key={`${s.start}-${s.label}`} type="button" className="section-band"
                style={{ left: `${left}%`, width: `${width}%`, ['--band' as string]: SECTION_COLORS[s.label] ?? '#475569' }}
                title={`${s.label}: ${s.start.toFixed(1)}–${s.end.toFixed(1)} s. Click to jump there and rename it.`}
                aria-haspopup="menu" aria-expanded={editing?.start === s.start}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onSeek(s.start); setEditing(s); }}>
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      )}
      {editing && (
        <div ref={menuRef} className="section-menu" role="menu" aria-label={`Rename section at ${editing.start.toFixed(1)} s`}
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
        </div>
      )}
      {suggestions.map((c) => {
        const pct = timeToViewportPercent(c.timestampSeconds, viewport);
        if (pct === null) return null;
        const label = c.suggestedLabel.replace(/ \(suggested\)$/, '');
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
