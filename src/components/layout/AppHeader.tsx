import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { CompiledShow, ExportValidationReport } from '../../types/cueforge';

export interface AppHeaderProps {
  compiledShow: CompiledShow;
  projectError: string;
  projectStatus: string;
  validationReport: ExportValidationReport;
  /** Workflow step bar, shown in the middle of the header. */
  children?: ReactNode;
}

export function AppHeader({ compiledShow, projectError, projectStatus, validationReport, children }: AppHeaderProps) {
  return (
    <>
    {/* Top Header & Live 1:1:1 Invariant Telemetry */}
    <header className="app-header">
      <div className="brand-group">
        <div className="brand-logo">CF</div>
        <div>
          <div className="brand-title">
            CueForge
            <span className="version-pill">grandMA3 2.5</span>
          </div>
          <div className="brand-subtitle">
            <span role="status">{projectError || projectStatus}</span>
          </div>
        </div>
      </div>

      {children}

      <div className="invariant-ribbon" aria-label="Core Invariant Status">
        <div className="invariant-stat">
          <span>Markers</span>
          <strong className="mono">{compiledShow.exportableMarkers.length}</strong>
        </div>
        <span className="invariant-equals">=</span>
        <div className="invariant-stat">
          <span>Cues</span>
          <strong className="mono">{compiledShow.cues.length}</strong>
        </div>
        <span className="invariant-equals">=</span>
        <div className="invariant-stat">
          <span>Events</span>
          <strong className="mono">{compiledShow.events.length}</strong>
        </div>
        {(() => {
          // An empty project is not an error: it just has nothing to export yet.
          const empty = !validationReport.isValid && validationReport.errors.length === 1 && compiledShow.cues.length === 0;
          const tone = validationReport.isValid ? 'ok' : empty ? 'empty' : 'error';
          const colors = { ok: ['rgba(16, 185, 129, 0.45)', '#6ee7b7'], empty: ['var(--border-subtle)', 'var(--text-secondary)'], error: ['rgba(239, 68, 68, 0.5)', '#fca5a5'] }[tone];
          return (
            <div className="invariant-stat" style={{ borderColor: colors[0] }}
              title={validationReport.isValid ? 'The show compiles and every cue has its event.' : validationReport.errors.join('\n')}>
              {tone === 'ok' ? <CheckCircle2 size={16} color="#10b981" /> : tone === 'error' ? <AlertTriangle size={16} color="#ef4444" /> : null}
              <span style={{ color: colors[1], fontWeight: 600 }}>
                {tone === 'ok' ? 'In sync' : tone === 'empty' ? 'No cues yet' : `${validationReport.errors.length} Validation Error(s)`}
              </span>
            </div>
          );
        })()}
      </div>
    </header>
    </>
  );
}
