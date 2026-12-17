import { useState, type MutableRefObject, type Dispatch, type SetStateAction } from 'react';
import { CheckCircle2, FileText, Pencil, Play, Sparkles, Trash2, X } from 'lucide-react';
import { ChartEditor } from '../chart/ChartEditor';
import { Marker } from '../../types/cueforge';
import { AnalysisMode } from '../../core/structureAnalysis';
import { AudioStem } from '../../core/stemManager';
import { promoteCandidateToMarker, TransientCandidate, FrequencyBand } from '../../core/multiBandAnalysis';
import { TimeSignature } from '../../core/metronome';
import type { ActiveTab } from '../activeTab';
import { MODEL_ATTRIBUTION } from '../../core/ml/musicAnalysis';
import type { ParsedChart } from '../../core/chart/chartParser';

export interface AnalysisTabProps {
  /** Optional chord chart (Planning Center PDF) that helps name the sections. */
  songChart?: ParsedChart | null;
  onSongChart?: (file: File | null) => void;
  /** Use a chart corrected by hand. */
  onEditChart?: (chart: ParsedChart) => void;
  analysisMessage: string;
  analysisMode: AnalysisMode;
  analysisSensitivity: number;
  bandFilter: FrequencyBand | "all";
  bpm: number;
  handleReanalyzeStems: (mode?: AnalysisMode) => Promise<void>;
  isAnalyzingStems: boolean;
  playbackBlob: MutableRefObject<Blob | undefined>;
  removeCandidates: (ids: Set<string>, verdict?: 'accepted' | 'dismissed') => void;
  /** Kinds of suggestion held back because the user keeps dismissing them. */
  learnedHidden?: { key: string; name: string; count: number }[];
  onForgetLearned?: () => void;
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

export function AnalysisTab({ songChart, onSongChart, onEditChart, learnedHidden = [], onForgetLearned, analysisMessage, analysisMode, analysisSensitivity, bandFilter, bpm, handleReanalyzeStems, isAnalyzingStems, playbackBlob, removeCandidates, seekPlayheadTo, setActiveTab, setAnalysisMode, setAnalysisSensitivity, setBandFilter, setMarkers, setSourceFilter, sourceFilter, stagedCandidates, stems, timeSignature }: AnalysisTabProps) {
  const [editingChart, setEditingChart] = useState(false);
  return (
                <div>
                  <section className="analyze-panel" aria-label="Analyze the song">
                    <fieldset className="analyze-modes" disabled={isAnalyzingStems}>
                      <legend>What should CueForge look for?</legend>
                      {([
                        ['structure', 'Song structure', 'Beats, bars and sections (intro, verse, chorus…). Suggests cues at builds, drops and breakdowns.'],
                        ['accents', 'Accents', 'Individual hits and attacks, per frequency band. Good for strobes and bumps.'],
                      ] as const).map(([mode, title, text]) => (
                        <label key={mode} className={`analyze-mode ${analysisMode === mode ? 'is-selected' : ''}`}>
                          <input type="radio" name="analysis-mode" value={mode} checked={analysisMode === mode}
                            onChange={() => setAnalysisMode(mode)} />
                          <span className="analyze-mode-title">{title}</span>
                          <span className="analyze-mode-text">{text}</span>
                        </label>
                      ))}
                    </fieldset>
                    <div className="analyze-controls">
                      <label className="analyze-sensitivity">
                        Sensitivity
                        <input type="range" min={0.2} max={0.9} step={0.05} value={analysisSensitivity}
                          onChange={(e) => setAnalysisSensitivity(Number(e.target.value))} />
                        <span className="mono">{Math.round(analysisSensitivity * 100)}%</span>
                      </label>
                      <button type="button" className="btn btn-primary btn-lg"
                        disabled={isAnalyzingStems || (stems.length === 0 && !playbackBlob.current)}
                        onClick={() => void handleReanalyzeStems(analysisMode)}>
                        <Sparkles size={15} />
                        {isAnalyzingStems ? 'Analyzing…' : stagedCandidates.length ? 'Analyze again' : 'Analyze song'}
                      </button>
                      <span role="status" className="analyze-status">{analysisMessage || (analysisMode === 'structure' && stagedCandidates.some((candidate) => candidate.eventKind !== 'section') ? 'These are earlier accent results. Analyze again for section suggestions.' : '')}</span>
                    </div>
                    {analysisMode === 'structure' && onSongChart && (
                      <div className="analyze-chart" aria-label="Song chart">
                        {songChart ? (
                          <>
                            <FileText size={14} aria-hidden />
                            <span className="analyze-chart-title">
                              {songChart.title ?? 'Chart'}
                              {songChart.key || songChart.bpm ? <span className="mono"> · {[songChart.key, songChart.bpm && `${songChart.bpm} BPM`, songChart.beatsPerBar && `${songChart.beatsPerBar}/4`].filter(Boolean).join(' · ')}</span> : null}
                            </span>
                            <ol className="analyze-chart-form" aria-label="Song form from the chart">
                              {songChart.sections.map((section, i) => (
                                <li key={i} title={section.name}>{section.label}{section.repeats > 1 ? ` ×${section.repeats}` : ''}</li>
                              ))}
                            </ol>
                            {onEditChart && !editingChart && (
                              <button type="button" className="btn btn-sm" onClick={() => setEditingChart(true)} title="Fix what CueForge read from the PDF: names, order, repeats, bars, key changes">
                                <Pencil size={13} /> Correct chart
                              </button>
                            )}
                            <button type="button" className="btn btn-sm" onClick={() => { setEditingChart(false); onSongChart(null); }} aria-label="Remove the chart">
                              <X size={13} /> Remove
                            </button>
                            {editingChart && onEditChart && (
                              <ChartEditor chart={songChart} onCancel={() => setEditingChart(false)}
                                onApply={(chart) => { setEditingChart(false); onEditChart(chart); }} />
                            )}
                          </>
                        ) : (
                          <label className="btn btn-sm analyze-chart-add" title="Optional. Section names and repeats from a Planning Center PDF chart help name what the audio shows; the audio still decides where sections start.">
                            <FileText size={13} aria-hidden /> Add chart (PDF, optional)
                            <input type="file" accept="application/pdf,.pdf" className="visually-hidden"
                              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onSongChart(file); }} />
                          </label>
                        )}
                      </div>
                    )}
                    {analysisMode === 'structure' && learnedHidden.length > 0 && (
                      <div className="analyze-learned" role="note">
                        <span>Not suggested, because you usually dismiss them: {learnedHidden.map((h) => `${h.name} (${h.count})`).join(', ')}.</span>
                        {onForgetLearned && <button type="button" className="btn btn-sm" onClick={onForgetLearned}>Suggest them again</button>}
                      </div>
                    )}
                    <div className="analyze-meta">
                      {analysisMode === 'structure' && <span>{bpm} BPM · {timeSignature.beats}/{timeSignature.unit} · change it from the tempo button above the timeline</span>}
                      {analysisMode === 'structure' && <span title={MODEL_ATTRIBUTION}>Models: Beat This! · All-In-One (local server) or LinkSeg (CC-BY 4.0)</span>}
                      {stems.length > 0 && <span>{stems.length} stem{stems.length === 1 ? '' : 's'} sharpen the result</span>}
                    </div>
                  </section>

                  {stagedCandidates.length > 0 && (
                    <div className="analyze-results-bar">
                      <strong>{stagedCandidates.length} suggestion{stagedCandidates.length === 1 ? '' : 's'}</strong>
                      <span>Confirm or dismiss them here or on the timeline.</span>
                      {analysisMode === 'accents' && (
                        <>
                          <select aria-label="Candidate source" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                            <option value="all">All sources</option>
                            {stems.map((stem) => <option key={stem.id} value={stem.id}>{stem.name}</option>)}
                          </select>
                          <div className="view-tabs" role="group" aria-label="Band">
                            {(['all', 'low', 'mid', 'high', 'full'] as const).map((b) => (
                              <button key={b} type="button" className={`view-tab ${bandFilter === b ? 'active' : ''}`} aria-pressed={bandFilter === b} onClick={() => setBandFilter(b)}>
                                {b === 'all' ? 'All' : b[0].toUpperCase() + b.slice(1)}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const visible = stagedCandidates.filter((c) => (bandFilter === 'all' || c.band === bandFilter) && (sourceFilter === 'all' || c.sourceStemId === sourceFilter));
                          setMarkers((prev) => [...prev, ...visible.map((c) => promoteCandidateToMarker(c))]);
                          removeCandidates(new Set(visible.map((c) => c.id)));
                          setActiveTab('markers');
                        }}
                        disabled={isAnalyzingStems}
                      >
                        <CheckCircle2 size={13} />
                        Accept all shown ({stagedCandidates.filter((c) => (bandFilter === 'all' || c.band === bandFilter) && (sourceFilter === 'all' || c.sourceStemId === sourceFilter)).length})
                      </button>
                    </div>
                  )}

                  {stagedCandidates.length === 0 ? (
                    <div className="analyze-empty">
                      {stems.length || playbackBlob.current
                        ? 'No suggestions waiting. Your confirmed cues stay when you analyze again.'
                        : 'Add audio or stems in the Import step first.'}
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
                                        removeCandidates(new Set([candidate.id]), 'accepted');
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
                                        removeCandidates(new Set([candidate.id]), 'dismissed')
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
