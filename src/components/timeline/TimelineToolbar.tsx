import type { Dispatch, SetStateAction } from 'react';
import { Download, Plus } from 'lucide-react';
import { ExportConfiguration, MarkerCategory } from '../../types/cueforge';
import { ProjectSummary, listLibraryProjects } from '../../core/projectLibrary';

export interface TimelineToolbarProps {
  addManualMarkerAtPlayhead: (category?: MarkerCategory) => void;
  audioFileName: string;
  config: ExportConfiguration;
  handleDownloadProject: () => Promise<void>;
  handleResetToDemo: () => Promise<void>;
  isAnalyzingStems: boolean;
  projectBusy: boolean;
  projectReady: boolean;
  setProjectList: Dispatch<SetStateAction<ProjectSummary[]>>;
  setProjectsOpen: Dispatch<SetStateAction<boolean>>;
  setProjectStatus: Dispatch<SetStateAction<string>>;
}

export function TimelineToolbar({ addManualMarkerAtPlayhead, audioFileName, config, handleDownloadProject, handleResetToDemo, isAnalyzingStems, projectBusy, projectReady, setProjectList, setProjectsOpen, setProjectStatus }: TimelineToolbarProps) {
  return (
    <>
            <div className="workspace-heading">
              <div><span className="eyebrow">TIMELINE</span><h1>{config.songTitle.replaceAll('_', ' ')}</h1></div>
              <span className="workspace-meta"><span className="status-dot" />{audioFileName}</span>
            </div>
            <div className="timeline-toolbar">
              <div className="transport-group">
                <button
                  type="button"
                  className="btn"
                  onClick={() => addManualMarkerAtPlayhead('Structure')}
                  title="Drop a confirmed marker at the current playhead (Shortcut: M)"
                >
                  <Plus size={15} />
                  Add cue
                </button>


              </div>
    <button className="btn" disabled={!projectReady || projectBusy || isAnalyzingStems} onClick={() => { setProjectsOpen(true); void listLibraryProjects().then(setProjectList).catch(() => setProjectStatus('Could not read project library.')); }}>Projects</button>
    <details className="disclosure project-menu"><summary>More</summary><div className="project-actions">

                <button
                  type="button"
                  className="btn"
                  onClick={handleDownloadProject}
                  title="Download complete project with audio and stems (.cueforge)"
                >
                  <Download size={15} />
                  Download project
                </button>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleResetToDemo}
                  title="Reset to default demo show"
                >
                  Open demo as new project
                </button>




              </div></details>

            </div>
    </>
  );
}
