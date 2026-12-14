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
        <div
          className="invariant-stat"
          style={{
            borderColor: validationReport.isValid
              ? 'rgba(16, 185, 129, 0.45)'
              : 'rgba(239, 68, 68, 0.5)',
          }}
        >
          {validationReport.isValid ? (
            <CheckCircle2 size={16} color="#10b981" />
          ) : (
            <AlertTriangle size={16} color="#ef4444" />
          )}
          <span style={{ color: validationReport.isValid ? '#6ee7b7' : '#fca5a5', fontWeight: 600 }}>
            {validationReport.isValid ? 'In sync' : `${validationReport.errors.length} Validation Error(s)`}
          </span>
        </div>
      </div>
    </header>
    </>
  );
}
