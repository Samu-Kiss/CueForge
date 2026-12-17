import { BrandMark } from './BrandMark';
import type { ReactNode } from 'react';
import { AlertTriangle, Bot, CheckCircle2 } from 'lucide-react';
import { CompiledShow, ExportValidationReport } from '../../types/cueforge';

export interface AppHeaderProps {
  compiledShow: CompiledShow;
  validationReport: ExportValidationReport;
  /** The open project's name and actions. */
  projectMenu?: ReactNode;
  /** Workflow step bar, shown in the middle of the header. */
  children?: ReactNode;
  /** An agent can reach this project (CueForge MCP server), and what it did last. */
  agent?: { connected: boolean; lastAction?: string };
}

export function AppHeader({ compiledShow, validationReport, projectMenu, children, agent }: AppHeaderProps) {
  return (
    <>
    {/* Top Header & Live 1:1:1 Invariant Telemetry */}
    <header className="app-header">
      <div className="brand-group">
        <BrandMark />
        {projectMenu}
      </div>

      {children}

      <div className="invariant-ribbon" aria-label="Core Invariant Status">
        {agent?.connected && (
          <div className="invariant-stat agent-status" role="status"
            title={'Agents can work on this project through the CueForge MCP server.' + (agent.lastAction ? '\nLast: ' + agent.lastAction : '')}>
            <Bot size={16} aria-hidden="true" />
            <span>{agent.lastAction ?? 'Agent ready'}</span>
          </div>
        )}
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
