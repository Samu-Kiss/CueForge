import { Play, Trash2 } from 'lucide-react';
import { ExportConfiguration, Marker, MarkerCategory } from '../../types/cueforge';
import { clampMarkerTime } from '../../core/timelineNavigation';
import { CATEGORY_COLORS } from '../categoryColors';

const TYPES: MarkerCategory[] = ['Structure', 'Hit', 'Effect', 'Note', 'Custom'];

export interface CueInspectorProps {
  marker: Marker | undefined;
  cueNumber?: number;
  absoluteSmpte?: string;
  config: ExportConfiguration;
  updateMarker: (id: string, patch: Partial<Marker>) => void;
  deleteMarker: (id: string) => void;
  seekPlayheadTo: (seconds: number, ensureVisible?: boolean) => void;
}

const nonNegative = (value: string) => Math.max(0, Number(value || 0));

/** Edits the selected cue: name, type, time, fade, delay and whether it is exported. */
export function CueInspector({ marker, cueNumber, absoluteSmpte, config, updateMarker, deleteMarker, seekPlayheadTo }: CueInspectorProps) {
  if (!marker) {
    return (
      <aside className="cue-inspector is-empty" aria-label="Cue inspector">
        <p>Select a cue in the list or on the timeline to edit it here.</p>
        <p className="cue-inspector-hint">Double-click a flag or press F2 to rename.</p>
      </aside>
    );
  }
  const id = marker.id;
  return (
    <aside className="cue-inspector" aria-label="Cue inspector">
      <div className="cue-inspector-head">
        <span className="cue-inspector-swatch" style={{ background: CATEGORY_COLORS[marker.category] }} aria-hidden="true" />
        <span className="mono">{cueNumber ? `Cue ${cueNumber}` : 'Not exported'}</span>
        {absoluteSmpte && <span className="mono cue-inspector-tc">{absoluteSmpte}</span>}
      </div>
      <label className="cue-field">
        <span>Name</span>
        <input type="text" value={marker.label} onChange={(e) => updateMarker(id, { label: e.target.value })} />
      </label>
      <div className="cue-field-grid">
        <label className="cue-field">
          <span>Type</span>
          <select value={marker.category} onChange={(e) => updateMarker(id, { category: e.target.value as MarkerCategory })}>
            {TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </label>
        <label className="cue-field">
          <span>Time (s)</span>
          <input type="number" className="mono" step={0.01} min={0} max={config.songDurationSeconds} value={marker.timestampSeconds}
            onChange={(e) => updateMarker(id, { timestampSeconds: clampMarkerTime(Number(e.target.value || 0), config.songDurationSeconds) })} />
        </label>
        <label className="cue-field">
          <span>Fade (s)</span>
          <input type="number" className="mono" step={0.1} min={0} value={marker.fadeInSeconds}
            onChange={(e) => updateMarker(id, { fadeInSeconds: nonNegative(e.target.value) })} />
        </label>
        <label className="cue-field">
          <span>Delay (s)</span>
          <input type="number" className="mono" step={0.1} min={0} value={marker.delaySeconds}
            onChange={(e) => updateMarker(id, { delaySeconds: nonNegative(e.target.value) })} />
        </label>
      </div>
      <label className="cue-check">
        <input type="checkbox" checked={marker.exportEnabled} onChange={(e) => updateMarker(id, { exportEnabled: e.target.checked })} />
        Export to grandMA3
      </label>
      <label className="cue-field">
        <span>Comment</span>
        <textarea rows={2} value={marker.comment ?? ''} placeholder="Shows as the cue Note in MA3"
          onChange={(e) => updateMarker(id, { comment: e.target.value || undefined })} />
      </label>
      <div className="cue-inspector-actions">
        <button type="button" className="btn btn-sm" onClick={() => seekPlayheadTo(marker.timestampSeconds, true)}>
          <Play size={12} /> Go to cue
        </button>
        <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteMarker(id)}>
          <Trash2 size={12} /> Delete cue
        </button>
      </div>
    </aside>
  );
}
