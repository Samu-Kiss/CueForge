import { Check, X } from 'lucide-react';
import type { TransientCandidate } from '../../core/multiBandAnalysis';
import { TimelineViewport, timeToViewportPercent } from '../../core/timelineNavigation';

export interface TimelineSection { start: number; end: number; label: string }

const SECTION_COLORS: Record<string, string> = {
  Intro: '#64748b', Verse: '#3b82f6', Chorus: '#f59e0b', Bridge: '#a855f7',
  Instrumental: '#10b981', Outro: '#64748b', Silence: '#334155',
};

const clampPct = (t: number, viewport: TimelineViewport) => {
  const pct = ((t - viewport.startSeconds) / Math.max(1e-6, viewport.visibleDurationSeconds)) * 100;
  return Math.max(0, Math.min(100, pct));
};

/**
 * Analysis results drawn on the timeline: a strip of section bands and dashed "ghost" pins for
 * suggested cues that can be confirmed or dismissed in place. Ghost pins are not cues until
 * confirmed, so they never reach the export.
 */
export function SuggestionLayer({ sections, suggestions, viewport, onConfirm, onDismiss, onSeek }: {
  sections: TimelineSection[];
  suggestions: TransientCandidate[];
  viewport: TimelineViewport;
  onConfirm: (id: string) => void;
  onDismiss: (id: string) => void;
  onSeek: (seconds: number) => void;
}) {
  const end = viewport.startSeconds + viewport.visibleDurationSeconds;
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
                title={`${s.label}: ${s.start.toFixed(1)}–${s.end.toFixed(1)} s (click to jump)`}
                onClick={(e) => { e.stopPropagation(); onSeek(s.start); }}>
                <span>{s.label}</span>
              </button>
            );
          })}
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
