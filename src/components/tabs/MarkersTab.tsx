import { sectionAt, sectionColor, type SongSection } from '../../core/sectionColors';
import { CATEGORY_COLORS } from '../categoryColors';
import { useState, type CSSProperties, type Dispatch, SetStateAction } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { ExportConfiguration, Marker, MarkerCategory } from '../../types/cueforge';
import { clampMarkerTime } from '../../core/timelineNavigation';

function CueSeconds({ value, label, onCommit }: {
  value: number; label: string; onCommit: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input type="number" min={0} step="0.01" className="cue-seconds mono"
    aria-label={label} value={draft ?? value}
    onFocus={e => e.currentTarget.select()}
    onChange={e => setDraft(e.currentTarget.value)}
    onKeyDown={e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDraft(null);
        e.currentTarget.select();
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
      }
    }}
    onBlur={e => {
      const seconds = e.currentTarget.valueAsNumber;
      if (draft !== null && Number.isFinite(seconds) && seconds >= 0 && seconds !== value) onCommit(seconds);
      setDraft(null);
    }} />;
}

export interface MarkersTabProps {
  sections: SongSection[];
  /** Highlight the same cue in the list and timeline. */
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

export function MarkersTab({ sections, addManualMarkerAtPlayhead, bulkCustomDelay, bulkCustomFade, compiledByMarkerId, config, deleteMarker, handleBulkCategory, handleBulkDelay, handleBulkDelete, handleBulkExportEnabled, handleBulkFade, handleBulkNudge, handleClearMarkerSelection, handleInvertMarkerSelection, handleSelectAllMarkers, handleSelectByCategory, markers, seekPlayheadTo, selectedMarkerIds, setBulkCustomDelay, setBulkCustomFade, setShowMarkerDetails, showMarkerDetails, sortedMarkers, toggleMarkerSelection, updateMarker, focusedMarkerId, onFocusMarker }: MarkersTabProps) {
  const [tool, setTool] = useState('Fade');
  return (
                <div>
                  {/* Bulk Action Bar (Rendered when markers are selected) */}
                  {selectedMarkerIds.size > 0 && (
                    <div className="bulk-action-bar" aria-label="Bulk Marker Actions">
                      <strong>{selectedMarkerIds.size} selected</strong>
                      <select aria-label="Edit selected cues" value={tool} onChange={e => setTool(e.target.value)}>
                        {['Fade', 'Delay', 'Nudge', 'Category'].map(name => <option key={name}>{name}</option>)}
                      </select>
                      <div className="bulk-action-group" hidden={tool !== 'Fade'}>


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
                          aria-label="Fade seconds" placeholder="Sec"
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

                      <div className="bulk-action-group" hidden={tool !== 'Delay'}>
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
                          aria-label="Delay seconds" placeholder="Sec"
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

                      <div className="bulk-action-group" hidden={tool !== 'Nudge'}>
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

                      <div className="bulk-action-group" hidden={tool !== 'Category'}>
                        <select
                          className="bulk-input"
                          aria-label="Cue category"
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
                      </div>
                      <div className="bulk-action-group bulk-end">
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkExportEnabled(true)}
                          title="Enable export for all selected markers"
                        >
                          Export on
                        </button>
                        <button
                          type="button"
                          className="bulk-chip"
                          onClick={() => handleBulkExportEnabled(false)}
                          title="Disable export for all selected markers"
                        >
                          Export off
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={handleBulkDelete}
                          title="Delete all selected markers"
                        >
                          <Trash2 size={12} />
                          Delete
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

    <div className="marker-tools" role="toolbar" aria-label="Select and add cues">
                    <div className="marker-tools-group">
                      <span className="marker-tools-label">Select</span>
                      <button type="button" className="btn btn-sm" onClick={handleSelectAllMarkers} title="Select every cue">All ({markers.length})</button>
                      <button type="button" className="btn btn-sm" onClick={handleInvertMarkerSelection} title="Invert the selection">Invert</button>
                      {(['Structure', 'Hit', 'Effect', 'Note'] as MarkerCategory[]).map((cat) => (
                        <button key={cat} type="button" className="btn btn-sm" onClick={() => handleSelectByCategory(cat)} title={`Select every ${cat} cue`}>{cat}</button>
                      ))}
                      {selectedMarkerIds.size > 0 && (
                        <button type="button" className="btn btn-sm" onClick={handleClearMarkerSelection} title="Deselect all">Clear</button>
                      )}
                    </div>
                    <div className="marker-tools-group">
                      <span className="marker-tools-label">Add at playhead</span>
                      {(['Structure', 'Hit', 'Effect', 'Note'] as MarkerCategory[]).map((cat) => (
                        <button key={cat} type="button" className="btn btn-sm" onClick={() => addManualMarkerAtPlayhead(cat)} title={`Add a ${cat} cue at the playhead`}>
                          <Plus size={13} aria-hidden="true" />{cat}
                        </button>
                      ))}
                    </div>
                      </div>
                  <div className="cue-summary">
                    <span>Sequence <b>{config.sequenceId}</b> {config.sequenceName}</span>
                    <span>Timecode <b>{config.timecodeId}</b> {config.timecodeName}</span>
                    <span>{config.frameRate} fps</span>
                    <button type="button" className="detail-toggle" aria-pressed={showMarkerDetails} onClick={() => setShowMarkerDetails((value) => !value)}>{showMarkerDetails ? "Hide technical columns" : "Show technical columns"}</button>
                  </div>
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
                          <th data-technical="">Export</th>
                          <th>Name</th>
                          <th>Type</th>
                          <th>Time (s)</th>
                          <th data-technical="">Final Relative / Absolute SMPTE</th>
                          <th>Fade (s)</th>
                          <th>Delay (s)</th>
                          <th data-technical="">MA3 Event Target</th>
                          <th>Note</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedMarkers.map((marker) => {
                          const compiled = compiledByMarkerId.get(marker.id);
                          const section = sectionAt(sections, marker.timestampSeconds);
                          const tint = section ? sectionColor(section.label) : CATEGORY_COLORS[marker.category];
                          const cueName = compiled ? 'cue ' + compiled.cueNumber : marker.label;
                          return (
                            <tr
                              key={marker.id}
                              style={{ '--cue-tint': tint, '--cue-type': CATEGORY_COLORS[marker.category] } as CSSProperties}
                              className={`${marker.exportEnabled ? '' : 'row-disabled'} ${selectedMarkerIds.has(marker.id) ? 'row-selected' : ''} ${focusedMarkerId === marker.id ? 'row-focused' : ''}`}
                              aria-current={focusedMarkerId === marker.id ? 'true' : undefined}
                              onClick={() => onFocusMarker?.(marker.id)}
                              onFocusCapture={() => onFocusMarker?.(marker.id)}
                            >
                              <td data-field="Select" style={{ textAlign: 'center' }}>
                                <input
                                  type="checkbox"
                                  checked={selectedMarkerIds.has(marker.id)}
                                  onChange={() => toggleMarkerSelection(marker.id)}
                                  title={`Select marker ${marker.label}`}
                                />
                              </td>
                              <th data-field="Cue" scope="row" className="cue-id">
                                {compiled ? `Cue ${compiled.cueNumber}` : '— (Off)'}
                                {section && <small title={section.label}>{section.label}</small>}
                              </th>
                              <td data-technical="" data-field="Export">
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
                              <td data-field="Name">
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
                              <td data-field="Type">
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
                              <td data-field="Time (s)">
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
                              <td data-technical="" data-field="Timecode" className="mono">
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
                              <td data-field="Fade (s)">
                                <CueSeconds value={marker.fadeInSeconds} label={'Fade seconds for ' + cueName}
                                  onCommit={fadeInSeconds => updateMarker(marker.id, { fadeInSeconds })} />
                              </td>
                              <td data-field="Delay (s)">
                                <CueSeconds value={marker.delaySeconds} label={'Delay seconds for ' + cueName}
                                  onCommit={delaySeconds => updateMarker(marker.id, { delaySeconds })} />
                              </td>
                              <td data-technical="" data-field="MA3 Event Target" className="mono" style={{ fontSize: '0.75rem' }}>
                                {compiled ? (
                                  <span>
                                    Go · Ev#{compiled.eventIndex}{' '}
                                    <strong style={{ color: '#f59e0b' }}>{compiled.token}</strong> → Seq{' '}
                                    {config.sequenceId} Cue {compiled.cueNumber}
                                    {marker.fadeOutSeconds != null && <small> / Out {marker.fadeOutSeconds} s</small>}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td data-field="Note" className="cue-note">
                                <textarea
                                  rows={1}
                                  aria-label={'Note for ' + cueName}
                                  placeholder="Add note"
                                  title={marker.comment || 'Exports to the grandMA3 cue Note'}
                                  value={marker.comment ?? ''}
                                  onChange={e => updateMarker(marker.id, { comment: e.target.value || undefined })}
                                />
                              </td>
                              <td data-field="Actions">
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
                </div>
  );
}
