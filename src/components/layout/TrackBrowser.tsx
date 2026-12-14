import type { ChangeEvent, Dispatch, SetStateAction } from 'react';
import { FileAudio, Layers, Plus, Volume2 } from 'lucide-react';
import { AudioStem } from '../../core/stemManager';
import { ActiveTab } from '../activeTab';

export interface TrackBrowserProps {
  audioFileName: string;
  handleStemUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleStemVolumeChange: (stemId: string, volume: number) => void;
  handleToggleStemMute: (stemId: string) => void;
  handleToggleStemSolo: (stemId: string) => void;
  isAnalyzingStems: boolean;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  stems: AudioStem[];
}

export function TrackBrowser({ audioFileName, handleStemUpload, handleStemVolumeChange, handleToggleStemMute, handleToggleStemSolo, isAnalyzingStems, setActiveTab, stems }: TrackBrowserProps) {
  return (
    <aside className="media-browser" aria-label="Project tracks">
      <div className="dock-heading"><Layers size={14} /><strong>Tracks</strong><span>{stems.length || 1}</span></div>
      <label className="btn track-import"><Plus size={14} /> Import stems
        <input type="file" multiple accept="audio/*" onChange={handleStemUpload} disabled={isAnalyzingStems} />
      </label>
      <div className="track-list">
        {stems.length === 0 ? <div className="browser-track">
          <div className="track-name"><FileAudio size={15} /><strong>Master audio</strong></div>
          <small>{audioFileName}</small>
          <span className="track-kind">Stereo mix</span>
        </div> : stems.map((stem, index) => <div className="browser-track" key={stem.id} style={{ borderLeftColor: stem.color }}>
          <div className="track-name"><span className="track-number">{String(index + 1).padStart(2, '0')}</span><strong title={stem.name}>{stem.name}</strong></div>
          <div className="track-controls"><span className="track-kind">{stem.stemType}</span>
            <button className="track-switch" aria-label={`Mute ${stem.name}`} aria-pressed={stem.muted} onClick={() => handleToggleStemMute(stem.id)}>M</button>
            <button className="track-switch solo" aria-label={`Solo ${stem.name}`} aria-pressed={stem.solo} onClick={() => handleToggleStemSolo(stem.id)}>S</button>
          </div>
          <label className="track-volume"><Volume2 size={12} /><input aria-label={`Volume ${stem.name}`} type="range" min="0" max="1" step="0.01" value={stem.volume} onChange={(e) => handleStemVolumeChange(stem.id, Number(e.target.value))} /></label>
        </div>)}
      </div>
      <button className="btn btn-sm" onClick={() => setActiveTab('stems')}>Open mixer</button>
      <div className="browser-footer"><span>KEYBOARD</span><p><kbd>Space</kbd> Play / pause</p><p><kbd>M</kbd> Add marker</p><p><kbd>Ctrl + wheel</kbd> Zoom timeline</p></div>
    </aside>
  );
}
