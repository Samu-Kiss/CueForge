import type { MutableRefObject, Dispatch, SetStateAction } from 'react';
import { CheckCircle2, Play, Sparkles, Trash2 } from 'lucide-react';
import { Marker } from '../../types/cueforge';
import { AnalysisMode } from '../../core/structureAnalysis';
import { AudioStem } from '../../core/stemManager';
import { promoteCandidateToMarker, TransientCandidate, FrequencyBand } from '../../core/multiBandAnalysis';
import { TimeSignature } from '../../core/metronome';
import type { ActiveTab } from '../activeTab';
import { MODEL_ATTRIBUTION } from '../../core/ml/musicAnalysis';

export interface AnalysisTabProps {
  analysisMessage: string;
  analysisMode: AnalysisMode;
  analysisSensitivity: number;
  bandFilter: FrequencyBand | "all";
  bpm: number;
  handleReanalyzeStems: (mode?: AnalysisMode) => Promise<void>;
  isAnalyzingStems: boolean;
  playbackBlob: MutableRefObject<Blob | undefined>;
  removeCandidates: (ids: Set<string>) => void;
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setAnalysisMode: Dispatch<SetStateAction<AnalysisMode>>;
  setAnalysisSensitivity: Dispatch<SetStateAction<number>>;
  setBandFilter: Dispatch<SetStateAction<FrequencyBand | "all">>;
  setMarkers: Dispatch<SetStateAction<Marker[]>>;
  setSourceFilter: Dispatch<SetStateAction<string>>;
  sourceFilter: string;
  stagedCandidates: TransientCandidate[];
  stems: AudioStem[];
  timeSignature: TimeSignature;
}

export function AnalysisTab({ analysisMessage, analysisMode, analysisSensitivity, bandFilter, bpm, handleReanalyzeStems, isAnalyzingStems, playbackBlob, removeCandidates, seekPlayheadTo, setActiveTab, setAnalysisMode, setAnalysisSensitivity, setBandFilter, setMarkers, setSourceFilter, sourceFilter, stagedCandidates, stems, timeSignature }: AnalysisTabProps) {
  return (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '0.85rem',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.75rem 1rem',
                      background: 'var(--bg-panel-elevated)',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '680px' }}>
                      Structure finds beats, bars and song sections (intro, verse, chorus…) with ML models, then suggests builds, drops and breakdowns on that grid. With stems loaded, the stems sharpen drops, builds and whether a part is rhythmic, melodic or sung. Accents finds individual attacks. Review before confirming.
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Sensitivity:
                        <input
                          type="range"
                          min={0.2}
                          max={0.9}
                          step={0.05}
                          value={analysisSensitivity}
                          onChange={(e) => setAnalysisSensitivity(Number(e.target.value))}
                          style={{ width: '80px' }}
                        />
                        <span className="mono">{Math.round(analysisSensitivity * 100)}%</span>
                      </label>
    <label className="field-label">Detection mode<select aria-label="Detection mode" value={analysisMode} disabled={isAnalyzingStems} onChange={(e) => {
                        const mode = e.target.value as AnalysisMode; setAnalysisMode(mode);
                        if (stems.length || playbackBlob.current) void handleReanalyzeStems(mode);
                      }}><option value="structure">Structure · sections</option><option value="accents">Accents · individual hits</option></select></label>
    <button className="btn btn-sm" disabled={isAnalyzingStems || (stems.length === 0 && !playbackBlob.current)} onClick={() => void handleReanalyzeStems()}>{isAnalyzingStems ? 'Analyzing…' : 'Analyze again'}</button>
                      {analysisMode === 'accents' && <select aria-label="Candidate source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} style={{ width: '160px' }}><option value="all">All sources</option>{stems.map((stem) => <option key={stem.id} value={stem.id}>{stem.name}</option>)}</select>}
                      <span role="status">{analysisMessage || (analysisMode === 'structure' && stagedCandidates.some((candidate) => candidate.eventKind !== 'section') ? 'These are previous accent results. Analyze again for section suggestions.' : '')}</span>
                      {analysisMode === 'structure' && <small className="analysis-meter">{bpm} BPM · {timeSignature.beats}/{timeSignature.unit} · adjust in Timeline tools</small>}
                      {analysisMode === 'structure' && <small className="analysis-meter" title={MODEL_ATTRIBUTION}>Models: Beat This! · LinkSeg (CC-BY 4.0)</small>}
                      {analysisMode === 'accents' && <><span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Band:</span>
                      {(['all', 'low', 'mid', 'high', 'full'] as const).map((b) => (
                        <button
                          key={b}
                          type="button"
                          className={`btn btn-sm ${bandFilter === b ? 'btn-primary' : ''}`}
                          onClick={() => setBandFilter(b)}
                        >
                          {b.toUpperCase()}
                        </button>
                      ))}</>}
                      {stagedCandidates.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            const toAdd = stagedCandidates
                              .filter((c) => (bandFilter === 'all' || c.band === bandFilter) && (sourceFilter === 'all' || c.sourceStemId === sourceFilter))
                              .map((c) => promoteCandidateToMarker(c));
                            setMarkers((prev) => [...prev, ...toAdd]);
                            removeCandidates(new Set(stagedCandidates.filter((c) => (bandFilter === 'all' || c.band === bandFilter) && (sourceFilter === 'all' || c.sourceStemId === sourceFilter)).map((c) => c.id)));
                            setActiveTab('markers');
                          }}
                          disabled={isAnalyzingStems}
                          title="Confirm all visible candidates into markers"
                        >
                          Confirm All Visible ({stagedCandidates.filter((c) => (bandFilter === 'all' || c.band === bandFilter) && (sourceFilter === 'all' || c.sourceStemId === sourceFilter)).length})
                        </button>
                      )}
                    </div>
                  </div>

                  {stagedCandidates.length === 0 ? (
                    <div
                      style={{
                        padding: '2.5rem 1rem',
                        textAlign: 'center',
                        background: 'var(--bg-input)',
                        borderRadius: '8px',
                        border: '1px dashed var(--border-subtle)',
                        color: 'var(--text-secondary)',
                        fontSize: '0.85rem',
                      }}
                    >
                      <Sparkles size={28} color="#f59e0b" style={{ margin: '0 auto 0.5rem' }} />
                      <div>{stems.length || playbackBlob.current ? 'No pending suggestions for this analysis.' : 'Add audio or stems to begin.'}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                        Structure looks for sustained section changes. Use Accents when you need individual hits. Confirmed markers are kept when you analyze again.
                      </div>
                    </div>
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="candidates-table-caption"
                      className="table-wrapper"
                    >
                      <table className="cue-table">
                        <caption id="candidates-table-caption">
                          Staged Multi-Band Transient Candidates
                        </caption>
                        <thead>
                          <tr>
                            <th>Band</th>
                            <th>Suggested Marker / Cue Label</th>
                            <th>Timestamp (s)</th>
                            <th>Category</th>
                            <th>Signal strength</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stagedCandidates
                            .filter((c) => bandFilter === 'all' || c.band === bandFilter)
                            .map((candidate) => (
                              <tr key={candidate.id}>
                                <th scope="row" className="mono">
                                  <span
                                    className="cat-badge"
                                    style={{
                                      background:
                                        candidate.band === 'low'
                                          ? 'rgba(239, 68, 68, 0.2)'
                                          : candidate.band === 'mid'
                                          ? 'rgba(59, 130, 246, 0.2)'
                                          : 'rgba(168, 85, 247, 0.2)',
                                      color:
                                        candidate.band === 'low'
                                          ? '#fca5a5'
                                          : candidate.band === 'mid'
                                          ? '#93c5fd'
                                          : '#d8b4fe',
                                    }}
                                  >
                                    {candidate.eventKind === 'section' ? 'SECTION' : candidate.band.toUpperCase()}
                                  </span>
                                </th>
                                <td style={{ fontWeight: 600 }}>{candidate.suggestedLabel}{candidate.explanation && <div className="candidate-explanation">{candidate.explanation}</div>}</td>
                                <td className="mono">{candidate.timestampSeconds.toFixed(3)}s</td>
                                <td>
                                  <span className={`cat-badge cat-${candidate.suggestedCategory}`}>
                                    {candidate.suggestedCategory}
                                  </span>
                                </td>
                                <td className="mono">{(candidate.energyScore * 100).toFixed(0)}%</td>
                                <td>
                                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-primary"
                                      onClick={() => {
                                        const promoted = promoteCandidateToMarker(candidate);
                                        setMarkers((prev) => [...prev, promoted]);
                                        removeCandidates(new Set([candidate.id]));
                                      }}
                                      disabled={isAnalyzingStems}
                                      title="Confirm candidate as marker"
                                    >
                                      <CheckCircle2 size={13} />
                                      Confirm (+1 Cue & Event)
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      onClick={() => seekPlayheadTo(candidate.timestampSeconds, true)}
                                      title="Preview playhead at timestamp"
                                    >
                                      <Play size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-danger"
                                      onClick={() =>
                                        removeCandidates(new Set([candidate.id]))
                                      }
                                      disabled={isAnalyzingStems}
                                      title="Dismiss candidate"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
  );
}
