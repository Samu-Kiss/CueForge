import { BrandMark } from './BrandMark';
import type { ReactNode } from 'react';
import { CompiledShow } from '../../types/cueforge';

export interface AppHeaderProps {
  compiledShow: CompiledShow;
  /** The open project's name and actions. */
  projectMenu?: ReactNode;
  /** Workflow step bar, shown in the middle of the header. */
  children?: ReactNode;
  agentAction?: string;
}

export function AppHeader({ compiledShow, projectMenu, children, agentAction }: AppHeaderProps) {
  return (
    <header className="app-header">
      <div className="brand-group">
        <BrandMark />
        {projectMenu}
      </div>

      {children}

      <div className="visually-hidden" role="group" aria-label="Core Invariant Status">
        <div><span>Markers</span> <strong>{compiledShow.exportableMarkers.length}</strong></div>
        <div><span>Cues</span> <strong>{compiledShow.cues.length}</strong></div>
        <div><span>Events</span> <strong>{compiledShow.events.filter((e) => e.inTimecode).length}</strong></div>
      </div>
      {agentAction && <div className="agent-notice" role="status">{agentAction}</div>}
    </header>

  );
}
