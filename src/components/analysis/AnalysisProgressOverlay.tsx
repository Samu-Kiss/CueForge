import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import type { MusicAnalysisStatus } from '../../core/ml/musicAnalysisClient';
import { describeStatus } from '../../core/ml/musicAnalysisClient';

export interface AnalysisRunState {
  startedAt: number;
  /** Stem files decoded so far, while importing stems. */
  importing?: { done: number; total: number };
  status: MusicAnalysisStatus | null;
  bpm?: number;
  beatsPerBar?: number;
  sections?: number;
}

type StepId = 'import' | 'models' | 'beats' | 'sections' | 'events';
const STEP_LABELS: Record<StepId, string> = {
  import: 'Import stems',
  models: 'Load analysis models',
  beats: 'Beats, bars and tempo',
  sections: 'Song sections',
  events: 'Musical moments',
};

function currentStep(run: AnalysisRunState): StepId {
  if (run.importing && run.importing.done < run.importing.total) return 'import';
  const s = run.status;
  if (!s || s.phase !== 'analyzing') return 'models';
  return s.stage === 'spectrogram' ? 'beats' : s.stage;
}

function stepProgress(run: AnalysisRunState, step: StepId): number | null {
  const s = run.status;
  if (step === 'import' && run.importing) return run.importing.done / Math.max(1, run.importing.total);
  if (step === 'models' && s?.phase === 'downloading' && s.total > 0) return Math.min(1, s.loaded / s.total);
  if (s?.phase === 'analyzing' && s.stage === step) {
    if (step === 'beats' || step === 'events') return s.fraction;
    if (s.localPhase === 'separating' && s.fraction > 0) return s.fraction;
  }
  return null;
}

/**
 * Blocks the app while stems import and the models run. The scrim is translucent so the
 * timeline behind it fills in live: beat grid first, then section bands, then suggestions.
 */
export function AnalysisProgressOverlay({ run, onCancel }: { run: AnalysisRunState; onCancel: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const steps: StepId[] = run.importing ? ['import', 'models', 'beats', 'sections', 'events'] : ['models', 'beats', 'sections', 'events'];
  const active = currentStep(run);
  const activeIndex = steps.indexOf(active);
  const percent = stepProgress(run, active);
  const seconds = Math.max(0, Math.round((now - run.startedAt) / 1000));
  const detail = active === 'import' && run.importing
    ? `Decoding stem ${Math.min(run.importing.done + 1, run.importing.total)} of ${run.importing.total}…`
    : run.status ? describeStatus(run.status) : 'Starting…';

  return (
    <div className="analysis-overlay" role="dialog" aria-modal="true" aria-labelledby="analysis-overlay-title"
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); if (e.key === 'Tab') { e.preventDefault(); cancelRef.current?.focus(); } }}>
      <div className="analysis-card" aria-busy="true">
        <div className="analysis-card-head">
          <Loader2 size={18} className="spin" aria-hidden="true" />
          <h2 id="analysis-overlay-title">Analyzing the song</h2>
          <span className="analysis-elapsed mono" aria-label={`${seconds} seconds elapsed`}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
        </div>
        <ol className="analysis-steps">
          {steps.map((step, i) => {
            const state = i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'pending';
            const value = percent === null ? undefined : Math.round(percent * 100);
            return (
              <li key={step} className={`analysis-step is-${state}`}>
                <span className="analysis-step-icon" aria-hidden="true">
                  {state === 'done' ? <Check size={14} /> : state === 'active' ? <Loader2 size={14} className="spin" /> : null}
                </span>
                <span className="analysis-step-label">{STEP_LABELS[step]}</span>
                {step === 'beats' && run.bpm ? <span className="analysis-step-result mono">{run.bpm.toFixed(1)} BPM · {run.beatsPerBar}/4</span> : null}
                {step === 'sections' && run.sections ? <span className="analysis-step-result mono">{run.sections} sections</span> : null}
                {state === 'active' && (
                  <span className="analysis-step-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-label={detail} aria-valuenow={value}>
                    <span style={value === undefined ? undefined : { width: `${value}%` }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="analysis-detail" role="status" aria-live="polite">{detail}{percent !== null && active !== 'models' && active !== 'import' ? ' · ' + Math.round(percent * 100) + '%' : ''}</p>
        <p className="analysis-hint">Step {activeIndex + 1} of {steps.length} · Results appear on the timeline as each step finishes.</p>
        <button ref={cancelRef} type="button" className="btn btn-sm" onClick={onCancel}>
          <X size={14} aria-hidden="true" /> Stop analysis
        </button>
      </div>
    </div>
  );
}
