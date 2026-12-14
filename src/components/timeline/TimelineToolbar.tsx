import type { ChangeEvent, Dispatch, SetStateAction } from 'react';
import { Download, FileAudio, FileCode, Layers, Plus } from 'lucide-react';
import { ExportConfiguration, MarkerCategory } from '../../types/cueforge';
import { ProjectSummary, listLibraryProjects } from '../../core/projectLibrary';
import { AudioStem } from '../../core/stemManager';

export interface TimelineToolbarProps {
  addManualMarkerAtPlayhead: (category?: MarkerCategory) => void;
  audioFileName: string;
  config: ExportConfiguration;
  handleAudioUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDawFileImport: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDownloadProject: () => Promise<void>;
  handleResetToDemo: () => Promise<void>;
  handleStemUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  isAnalyzingStems: boolean;
  projectBusy: boolean;
  projectReady: boolean;
  setProjectList: Dispatch<SetStateAction<ProjectSummary[]>>;
  setProjectsOpen: Dispatch<SetStateAction<boolean>>;
  setProjectStatus: Dispatch<SetStateAction<string>>;
  stems: AudioStem[];
}

export function TimelineToolbar({ addManualMarkerAtPlayhead, audioFileName, config, handleAudioUpload, handleDawFileImport, handleDownloadProject, handleResetToDemo, handleStemUpload, isAnalyzingStems, projectBusy, projectReady, setProjectList, setProjectsOpen, setProjectStatus, stems }: TimelineToolbarProps) {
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
                <label className="btn" style={{ cursor: 'pointer' }}>
                  <FileAudio size={15} />
                  Add audio
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleAudioUpload}
                    style={{ display: 'none' }}
                  />
                </label>
    <button className="btn" disabled={!projectReady || projectBusy || isAnalyzingStems} onClick={() => { setProjectsOpen(true); void listLibraryProjects().then(setProjectList).catch(() => setProjectStatus('Could not read project library.')); }}>Projects</button>
    <details className="disclosure project-menu"><summary>More</summary><div className="project-actions">
                <label className="btn" style={{ cursor: 'pointer' }} title="Import markers from Reaper (.csv), Audacity (.txt), or CueForge (.json)">
                  <FileCode size={15} />
                  Import markers / JSON
                  <input
                    type="file"
                    accept=".csv,.txt,.tsv,.json"
                    onChange={handleDawFileImport}
                    style={{ display: 'none' }}
                  />
                </label>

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



                <label
                  className="btn"
                  style={{
                    cursor: 'pointer',
                    background: 'rgba(56, 189, 248, 0.12)',
                    borderColor: 'rgba(56, 189, 248, 0.4)',
                  }}
                  title="Upload multi-track stems (Drums, Bass, Vocals, Synths, etc.)"
                >
                  <Layers size={15} color="#38bdf8" />
                  Add stems ({stems.length})
                  <input
                    type="file"
                    multiple
                    accept="audio/*"
                    onChange={handleStemUpload}
                    style={{ display: 'none' }}
                  />
                </label>

              </div></details>

            </div>
    </>
  );
}
