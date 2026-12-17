import type { ChangeEvent, Dispatch, SetStateAction } from 'react';
import { ImportDropZone } from '../layout/ImportDropZone';
import { FileAudio, FileCode, FileText, Layers, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ExportConfiguration } from '../../types/cueforge';
import { AnalysisMode } from '../../core/structureAnalysis';
import { STEM_ANALYSIS_LABELS } from '../../core/stemAnalysis';
import { AudioStem, StemType } from '../../core/stemManager';
import { TransientCandidate } from '../../core/multiBandAnalysis';
import { StemCanvasWaveform } from '../waveform/StemCanvasWaveform';
import type { ActiveTab } from '../activeTab';
import type { ParsedChart } from '../../core/chart/chartParser';
import { TrimPanel, type TrimControls } from './TrimPanel';

export interface MixerTabProps {
  analysisMode: AnalysisMode;
  config: ExportConfiguration;
  handlePromoteAllStemCandidates: () => void;
  handlePromoteStemCandidates: (stemId: string) => void;
  handleRemoveStem: (stemId: string) => void;
  handleStemTypeChange: (stemId: string, newType: StemType) => void;
  handleStemUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleAudioUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDawFileImport: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  /** The chord chart that names the sections, and how to load one. */
  songChart: ParsedChart | null;
  onSongChart: (file: File) => void;
  /** Cutting the song to a part of it. */
  trim: TrimControls;
  handleStemVolumeChange: (stemId: string, volume: number) => void;
  handleToggleStemMute: (stemId: string) => void;
  handleToggleStemSolo: (stemId: string) => void;
  isAnalyzingStems: boolean;
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setStems: Dispatch<SetStateAction<AudioStem[]>>;
  stagedCandidates: TransientCandidate[];
  stems: AudioStem[];
}

export function MixerTab({ analysisMode, config, handlePromoteAllStemCandidates, handlePromoteStemCandidates, handleRemoveStem, handleStemTypeChange, handleStemUpload, handleAudioUpload, handleDawFileImport, songChart, onSongChart, trim, handleStemVolumeChange, handleToggleStemMute, handleToggleStemSolo, isAnalyzingStems, seekPlayheadTo, setActiveTab, setStems, stagedCandidates, stems }: MixerTabProps) {
  return (
    <div>
      <div className="import-zones">
        <ImportDropZone
          title="Master audio"
          hint="The full mix. Drop a WAV, MP3, FLAC or AIFF here."
          buttonLabel="Choose master audio"
          accept="audio/*"
          icon={<FileAudio size={20} />}
          onFiles={handleAudioUpload}
          disabled={isAnalyzingStems}
        />
        <ImportDropZone
          title="Stems"
          hint="Drums, bass, vocals, synths… They sharpen the analysis and get their own lanes."
          buttonLabel="Add stems"
          accept="audio/*"
          multiple
          icon={<Layers size={20} />}
          onFiles={handleStemUpload}
          disabled={isAnalyzingStems}
        />
        <ImportDropZone
          title="Chord chart"
          hint={songChart
            ? `${songChart.title ?? 'Chart'}: ${songChart.sections.length} section${songChart.sections.length === 1 ? '' : 's'} read. Check or correct them in Analyze.`
            : 'A PDF from Planning Center. Its section names, repeats and key changes name what the audio shows.'}
          buttonLabel={songChart ? 'Choose another chart' : 'Add chart PDF'}
          accept="application/pdf,.pdf"
          icon={<FileText size={20} />}
          onFiles={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onSongChart(file); }}
        >
          {songChart && <button type="button" className="btn btn-sm" onClick={() => setActiveTab('candidate-shelf')}>Review in Analyze</button>}
        </ImportDropZone>
        <ImportDropZone
          title="Markers from a DAW"
          hint="Reaper (.csv), Audacity (.txt) or a CueForge file (.json)."
          buttonLabel="Import markers"
          accept=".csv,.txt,.tsv,.json"
          icon={<FileCode size={20} />}
          onFiles={handleDawFileImport}
        />
      </div>

      <TrimPanel {...trim} />

      {stems.length > 0 && (
        <div className="import-stems-bar">
          <strong>{stems.length} stem{stems.length === 1 ? '' : 's'}</strong>
          <span>Mute, solo and balance them here; they play in sync with the master.</span>
          <button type="button" className="btn btn-sm" onClick={() => setActiveTab('candidate-shelf')}>
            <Sparkles size={13} />
            Go to Analyze ({stagedCandidates.length})
          </button>
          {analysisMode === 'accents' && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handlePromoteAllStemCandidates}
              disabled={isAnalyzingStems || stems.every((s) => s.candidates.length === 0)}
            >
              Accept all stem hits ({stems.reduce((acc, s) => acc + s.candidates.length, 0)})
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => setStems([])}>
            <Trash2 size={13} />
            Remove all stems
          </button>
        </div>
      )}

      {/* Stem Tracks List */}
      {stems.length === 0 ? (
        <div
          style={{
            padding: '3rem 1.5rem',
            textAlign: 'center',
            background: 'var(--bg-panel)',
            border: '1px dashed var(--border-subtle)',
            borderRadius: '10px',
          }}
        >
          <Layers
            size={42}
            color="var(--text-muted)"
            style={{ margin: '0 auto 1rem', display: 'block' }}
          />
          <h4
            style={{
              fontSize: '1rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              marginBottom: '0.5rem',
            }}
          >
            No Multi-Track Stems Loaded Yet
          </h4>
          <p
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
              maxWidth: '560px',
              margin: '0 auto 1.5rem',
              lineHeight: 1.5,
            }}
          >
            Load individual audio stems (e.g. <code>Drums.wav</code>, <code>Bass.wav</code>, <code>Vocals.wav</code>, <code>Synths.wav</code>).
            CueForge will automatically infer their instrument type, isolate kick/snare transients from vocal sibilance, and let you preview and mix them in real-time.
          </p>
          <label
            className="btn btn-accent"
            style={{ cursor: 'pointer', display: 'inline-flex', padding: '0.65rem 1.25rem' }}
          >
            <Plus size={16} />
            Upload Multi-Stem Files (WAV / MP3 / FLAC)
            <input
              type="file"
              multiple
              accept="audio/*"
              onChange={handleStemUpload}
              style={{ display: 'none' }}
            />
          </label>
        </div>
      ) : (
        <div className="stem-mixer-container">
          {stems.map((stem) => (
            <div key={stem.id} className="stem-card">
              <div className="stem-card-header">
                <div className="stem-identity">
                  <div
                    className="stem-color-pill"
                    style={{ backgroundColor: stem.color }}
                  />
                  <div>
                    <span className="stem-name">{stem.name}</span>
                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.2rem' }}>
                      <select
                        value={stem.stemType}
                        disabled={isAnalyzingStems}
                        onChange={(e) => handleStemTypeChange(stem.id, e.target.value as StemType)}
                        style={{
                          fontSize: '0.72rem',
                          padding: '0.15rem 0.4rem',
                          borderRadius: '4px',
                          background: 'var(--bg-input)',
                          color: stem.color,
                          border: `1px solid ${stem.color}66`,
                          fontWeight: 600,
                        }}
                      >
                        <option value="drums">Drums (Hit)</option>
                        <option value="bass">Bass (Hit)</option>
                        <option value="vocals">Vocals (Structure)</option>
                        <option value="other">Other / Synths (Effect)</option>
                        <option value="custom">Custom (Custom)</option>
                      </select>

                      <span
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {stem.durationSeconds.toFixed(1)}s · {stem.candidates.length} pending · {analysisMode === 'structure' ? 'Used in combined section analysis' : STEM_ANALYSIS_LABELS[stem.stemType]}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="stem-actions-strip">
                  <button
                    type="button"
                    className={`stem-btn-mute ${stem.muted ? 'active' : ''}`}
                    onClick={() => handleToggleStemMute(stem.id)}
                    title={stem.muted ? 'Unmute Stem' : 'Mute Stem'}
                  >
                    M
                  </button>

                  <button
                    type="button"
                    className={`stem-btn-solo ${stem.solo ? 'active' : ''}`}
                    onClick={() => handleToggleStemSolo(stem.id)}
                    title={stem.solo ? 'Unsolo Stem' : 'Solo Stem'}
                  >
                    S
                  </button>

                  <div className="stem-vol-slider" title={`Volume: ${Math.round(stem.volume * 100)}%`}>
                    <span>Vol</span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={stem.volume}
                      onChange={(e) => handleStemVolumeChange(stem.id, parseFloat(e.target.value))}
                    />
                    <span style={{ width: '30px', textAlign: 'right' }}>
                      {Math.round(stem.volume * 100)}%
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handlePromoteStemCandidates(stem.id)}
                    disabled={isAnalyzingStems || stem.candidates.length === 0}
                    title={`Promote ${stem.candidates.length} transients directly to confirmed MA3 cues (1:1:1 invariant)`}
                    style={{
                      borderColor: `${stem.color}66`,
                      color: stem.color,
                    }}
                  >
                    <Sparkles size={12} />
                    Promote to Cues ({stem.candidates.length})
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm btn-icon"
                    disabled={isAnalyzingStems}
                    onClick={() => handleRemoveStem(stem.id)}
                    title="Remove Stem"
                    style={{ color: 'var(--accent-red)' }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Mini Stem Waveform */}
              <StemCanvasWaveform
                peaks={stem.waveformPeaks}
                color={stem.color}
                songDurationSeconds={config.songDurationSeconds}
                onSeekFraction={(frac) =>
                  seekPlayheadTo(frac * config.songDurationSeconds, true)
                }
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
