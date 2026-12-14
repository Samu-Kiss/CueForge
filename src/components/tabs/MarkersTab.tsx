import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { ExportConfiguration, Marker, MarkerCategory } from '../../types/cueforge';
import { clampMarkerTime } from '../../core/timelineNavigation';

export interface MarkersTabProps {
  /** Shown beside the cue list. */
  inspector?: ReactNode;
  /** The cue shown in the inspector. */
  focusedMarkerId?: string | null;
  onFocusMarker?: (markerId: string) => void;
  addManualMarkerAtPlayhead: (category?: MarkerCategory) => void;
  bulkCustomDelay: string;
  bulkCustomFade: string;
  compiledByMarkerId: Map<string, { cueNumber: number; eventIndex: number; token: string; relativeTime: string; absoluteSmpte: string; ma3Time: string; totalFrames: number; }>;
  config: ExportConfiguration;
  deleteMarker: (id: string) => void;
  handleBulkCategory: (category: MarkerCategory) => void;
  handleBulkDelay: (seconds: number) => void;
  handleBulkDelete: () => void;
  handleBulkExportEnabled: (exportEnabled: boolean) => void;
  handleBulkFade: (seconds: number) => void;
  handleBulkNudge: (deltaSeconds: number) => void;
  handleClearMarkerSelection: () => void;
  handleInvertMarkerSelection: () => void;
  handleSelectAllMarkers: () => void;
  handleSelectByCategory: (cat: MarkerCategory) => void;
  markers: Marker[];
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  selectedMarkerIds: Set<string>;
  setBulkCustomDelay: Dispatch<SetStateAction<string>>;
  setBulkCustomFade: Dispatch<SetStateAction<string>>;
  setShowMarkerDetails: Dispatch<SetStateAction<boolean>>;
  showMarkerDetails: boolean;
  sortedMarkers: Marker[];
  toggleMarkerSelection: (id: string) => void;
  updateMarker: (id: string, patch: Partial<Marker>) => void;
}

export function MarkersTab({ addManualMarkerAtPlayhead, bulkCustomDelay, bulkCustomFade, compiledByMarkerId, config, deleteMarker, handleBulkCategory, handleBulkDelay, handleBulkDelete, handleBulkExportEnabled, handleBulkFade, handleBulkNudge, handleClearMarkerSelection, handleInvertMarkerSelection, handleSelectAllMarkers, handleSelectByCategory, markers, seekPlayheadTo, selectedMarkerIds, setBulkCustomDelay, setBulkCustomFade, setShowMarkerDetails, showMarkerDetails, sortedMarkers, toggleMarkerSelection, updateMarker, focusedMarkerId, onFocusMarker, inspector }: MarkersTabProps) {
  return (
                <div>
                  {/* Bulk Action Bar (Rendered when markers are selected) */}
                  {selectedMarkerIds.size > 0 && (
                    <div className="bulk-action-bar" aria-label="Bulk Marker Actions">
                      <div className="bulk-action-group">
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                          {selectedMarkerIds.size} Selected:
                        </span>

                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Fade:</span>
                        {([0, 0.5, 1.0, 2.0] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            className="bulk-chip"
                            onClick={() => handleBulkFade(s)}
                          >
                            {s}s
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          className="bulk-input"
                          placeholder="Custom"
                          value={bulkCustomFade}
                          onChange={(e) => setBulkCustomFade(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleBulkFade(Number(bulkCustomFade));
                          }}
                        />
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkFade(Number(bulkCustomFade))}
                        >
                          Set
                        </button>
                      </div>

                      <div className="bulk-action-group">
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Delay:</span>
                        {([0, 0.2] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            className="bulk-chip"
                            onClick={() => handleBulkDelay(s)}
                          >
                            {s}s
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          className="bulk-input"
                          placeholder="Custom"
                          value={bulkCustomDelay}
                          onChange={(e) => setBulkCustomDelay(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleBulkDelay(Number(bulkCustomDelay));
                          }}
                        />
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkDelay(Number(bulkCustomDelay))}
                        >
                          Set
                        </button>
                      </div>

                      <div className="bulk-action-group">
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Nudge:</span>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(-5 / config.frameRate)}
                          title="Nudge -5 frames"
                        >
                          -5f
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(-1 / config.frameRate)}
                          title="Nudge -1 frame"
                        >
                          -1f
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(-0.1)}
                          title="Nudge -100ms"
                        >
                          -100ms
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(0.1)}
                          title="Nudge +100ms"
                        >
                          +100ms
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(1 / config.frameRate)}
                          title="Nudge +1 frame"
                        >
                          +1f
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkNudge(5 / config.frameRate)}
                          title="Nudge +5 frames"
                        >
                          +5f
                        </button>
                      </div>

                      <div className="bulk-action-group">
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Category:</span>
                        <select
                          className="bulk-input"
                          style={{ width: '85px' }}
                          onChange={(e) => {
                            if (e.target.value) {
                              handleBulkCategory(e.target.value as MarkerCategory);
                              e.target.value = '';
                            }
                          }}
                          defaultValue=""
                        >
                          <option value="" disabled>Change...</option>
                          <option value="Structure">Structure</option>
                          <option value="Hit">Hit</option>
                          <option value="Effect">Effect</option>
                          <option value="Note">Note</option>
                          <option value="Custom">Custom</option>
                        </select>

                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkExportEnabled(true)}
                          title="Enable export for all selected markers"
                        >
                          Enable
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkExportEnabled(false)}
                          title="Disable export for all selected markers"
                        >
                          Disable
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={handleBulkDelete}
                          title="Delete all selected markers"
                        >
                          <Trash2 size={12} />
                          Delete ({selectedMarkerIds.size})
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={handleClearMarkerSelection}
                          title="Clear selection"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  )}

    <details className="disclosure marker-tools"><summary>Selection & marker tools</summary>              <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '0.75rem',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Select:</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={handleSelectAllMarkers}
                        title="Select all markers"
                      >
                        All ({markers.length})
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={handleInvertMarkerSelection}
                        title="Invert current selection"
                      >
                        Invert
                      </button>
                      {selectedMarkerIds.size > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={handleClearMarkerSelection}
                          title="Deselect all"
                        >
                          Clear
                        </button>
                      )}
                      <select
                        className="tempo-select"
                        style={{ fontSize: '0.72rem', padding: '0.15rem 0.4rem' }}
                        onChange={(e) => {
                          if (e.target.value) {
                            handleSelectByCategory(e.target.value as MarkerCategory);
                            e.target.value = '';
                          }
                        }}
                        defaultValue=""
                        title="Select all markers in category"
                      >
                        <option value="" disabled>By Category...</option>
                        <option value="Structure">Structure</option>
                        <option value="Hit">Hit</option>
                        <option value="Effect">Effect</option>
                        <option value="Note">Note</option>
                        <option value="Custom">Custom</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {(['Structure', 'Hit', 'Effect', 'Note'] as MarkerCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          className="btn btn-sm"
                          onClick={() => addManualMarkerAtPlayhead(cat)}
                        >
                          <Plus size={13} />+ {cat}
                        </button>
                      ))}
                    </div>
                  </div>

    </details>
                  <button type="button" className="detail-toggle" aria-pressed={showMarkerDetails} onClick={() => setShowMarkerDetails((value) => !value)}>{showMarkerDetails ? "Hide technical columns" : "Show technical columns"}</button>
                  <div className="cue-workspace">
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="marker-editor-table-caption"
                    className={`table-wrapper marker-table ${showMarkerDetails ? "" : "marker-table-simple"}`}
                  >
                    <table className="cue-table">
                      <caption id="marker-editor-table-caption">
                        Chronological Marker and grandMA3 Cue Editor
                      </caption>
                      <thead>
                        <tr>
                          <th style={{ width: '38px', textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={markers.length > 0 && selectedMarkerIds.size === markers.length}
                              onChange={(e) => {
                                if (e.target.checked) handleSelectAllMarkers();
                                else handleClearMarkerSelection();
                              }}
                              title="Select / Deselect all markers"
                            />
                          </th>
                          <th>Cue #</th>
                          <th>Export</th>
                          <th>Marker</th>
                          <th>Type</th>
                          <th>Time (s)</th>
                          <th>Final Relative / Absolute SMPTE</th>
                          <th>Cue Fade / Delay (s)</th>
                          <th>MA3 Event Target</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedMarkers.map((marker) => {
                          const compiled = compiledByMarkerId.get(marker.id);
                          return (
                            <tr
                              key={marker.id}
                              className={`${marker.exportEnabled ? '' : 'row-disabled'} ${selectedMarkerIds.has(marker.id) ? 'row-selected' : ''} ${focusedMarkerId === marker.id ? 'row-focused' : ''}`}
                              aria-current={focusedMarkerId === marker.id ? 'true' : undefined}
                              onClick={() => onFocusMarker?.(marker.id)}
                              onFocusCapture={() => onFocusMarker?.(marker.id)}
                            >
                              <td style={{ textAlign: 'center' }}>
                                <input
                                  type="checkbox"
                                  checked={selectedMarkerIds.has(marker.id)}
                                  onChange={() => toggleMarkerSelection(marker.id)}
                                  title={`Select marker ${marker.label}`}
                                />
                              </td>
                              <th scope="row" className="mono">
                                {compiled ? `Cue ${compiled.cueNumber}` : '— (Off)'}
                              </th>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={marker.exportEnabled}
                                  onChange={(e) =>
                                    updateMarker(marker.id, {
                                      exportEnabled: e.target.checked,
                                    })
                                  }
                                  title="Explicitly enable or disable export for this marker"
                                />
                              </td>
                              <td>
                                <input
                                  type="text"
                                  aria-label={`Name of ${compiled ? `cue ${compiled.cueNumber}` : 'marker'}`}
                                  data-marker-name={marker.id}
                                  value={marker.label}
                                  onChange={(e) =>
                                    updateMarker(marker.id, { label: e.target.value })
                                  }
                                  style={{ minWidth: '170px' }}
                                />
                              </td>
                              <td>
                                <select
                                  aria-label={`Type of ${compiled ? `cue ${compiled.cueNumber}` : 'marker'}`}
                                  value={marker.category}
                                  onChange={(e) =>
                                    updateMarker(marker.id, {
                                      category: e.target.value as MarkerCategory,
                                    })
                                  }
                                  style={{ width: '115px' }}
                                >
                                  <option value="Structure">Structure</option>
                                  <option value="Hit">Hit</option>
                                  <option value="Effect">Effect</option>
                                  <option value="Note">Note</option>
                                  <option value="Custom">Custom</option>
                                </select>
                              </td>
                              <td>
                                <input
                                  type="number"
                                  step={0.01}
                                  min={0}
                                  max={config.songDurationSeconds}
                                  className="mono"
                                  value={marker.timestampSeconds}
                                  onChange={(e) =>
                                    updateMarker(marker.id, {
                                      timestampSeconds: clampMarkerTime(
                                        Number(e.target.value || 0),
                                        config.songDurationSeconds
                                      ),
                                    })
                                  }
                                  style={{ width: '92px' }}
                                />
                              </td>
                              <td className="mono">
                                {compiled ? (
                                  <div>
                                    <div style={{ color: 'var(--accent-cyan)', fontSize: '0.75rem' }}>
                                      Rel: {compiled.relativeTime}
                                    </div>
                                    <div style={{ color: 'var(--accent-ma3)', fontWeight: 700 }}>
                                      ABS: {compiled.absoluteSmpte}
                                    </div>
                                  </div>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)' }}>Excluded by user</span>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                                  <input
                                    type="number"
                                    step={0.1}
                                    min={0}
                                    value={marker.fadeInSeconds}
                                    onChange={(e) =>
                                      updateMarker(marker.id, {
                                        fadeInSeconds: Math.max(0, Number(e.target.value || 0)),
                                      })
                                    }
                                    title="Cue Fade In (seconds)"
                                    style={{ width: '64px' }}
                                  />
                                  <span style={{ color: 'var(--text-muted)' }}>/</span>
                                  <input
                                    type="number"
                                    step={0.1}
                                    min={0}
                                    value={marker.delaySeconds}
                                    onChange={(e) =>
                                      updateMarker(marker.id, {
                                        delaySeconds: Math.max(0, Number(e.target.value || 0)),
                                      })
                                    }
                                    title="Cue Delay (seconds)"
                                    style={{ width: '64px' }}
                                  />
                                </div>
                              </td>
                              <td className="mono" style={{ fontSize: '0.75rem' }}>
                                {compiled ? (
                                  <span>
                                    Ev#{compiled.eventIndex}{' '}
                                    <strong style={{ color: '#f59e0b' }}>{compiled.token}</strong> → Seq{' '}
                                    {config.sequenceId} Cue {compiled.cueNumber}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '0.35rem' }}>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => seekPlayheadTo(marker.timestampSeconds, true)}
                                    title="Jump playhead to marker"
                                    aria-label={`Go to ${marker.label}`}
                                  >
                                    <Play size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger"
                                    onClick={() => deleteMarker(marker.id)}
                                    title="Delete marker"
                                    aria-label={`Delete ${marker.label}`}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {inspector}
                  </div>
                </div>
  );
}
