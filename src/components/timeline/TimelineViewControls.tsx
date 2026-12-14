import type { Dispatch, SetStateAction } from 'react';
import { Layers, ZoomIn, ZoomOut } from 'lucide-react';
import { AudioStem } from '../../core/stemManager';
import { TimeSignature } from '../../core/metronome';
import { TimelineViewport } from '../../core/timelineNavigation';

export interface TimelineViewControlsProps {
  bpm: number;
  handleZoom: (targetZoom: number, anchorSeconds?: number) => void;
  multitrackView: boolean;
  setMultitrackView: Dispatch<SetStateAction<boolean>>;
  stems: AudioStem[];
  timeSignature: TimeSignature;
  viewport: TimelineViewport;
}

export function TimelineViewControls({ bpm, handleZoom, multitrackView, setMultitrackView, stems, timeSignature, viewport }: TimelineViewControlsProps) {
  return (
    <div className="edit-toolbar" aria-label="Timeline view controls">
      <span className="edit-toolbar-label"><Layers size={13} /> Arrangement <span className="zoom-readout">{viewport.zoomFactor.toFixed(1)}×</span></span>
      <span className="tempo-chip">{bpm} BPM <span>·</span> {timeSignature.beats}/{timeSignature.unit}</span>
      <div className="edit-toolbar-actions">
        {stems.length > 0 && <button className="btn btn-sm" aria-pressed={multitrackView} onClick={() => setMultitrackView((value) => !value)}>{multitrackView ? 'Tracks' : 'Mix'}</button>}
        <button className="btn btn-sm" aria-label="Zoom timeline out" onClick={() => handleZoom(viewport.zoomFactor / 1.5)} disabled={viewport.zoomFactor <= 1}><ZoomOut size={14} /></button>
        <button className="btn btn-sm" onClick={() => handleZoom(1)} title="Fit entire song">Fit</button>
        <button className="btn btn-sm" aria-label="Zoom timeline in" onClick={() => handleZoom(viewport.zoomFactor * 1.5)} disabled={viewport.zoomFactor >= 256}><ZoomIn size={14} /></button>
      </div>
    </div>
  );
}
