import type { Dispatch, SetStateAction } from 'react';
import { Clock, Grid, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import { Marker } from '../../types/cueforge';
import { AudioStem } from '../../core/stemManager';
import { TransientCandidate } from '../../core/multiBandAnalysis';
import { ActiveTab } from '../activeTab';

export interface TabBarProps {
  activeTab: ActiveTab;
  markers: Marker[];
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  stagedCandidates: TransientCandidate[];
  stems: AudioStem[];
}

export function TabBar({ activeTab, markers, setActiveTab, stagedCandidates, stems }: TabBarProps) {
  return (
    <div className="panel-header">
      <div className="tab-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'markers'}
          className={`tab-btn ${activeTab === 'markers' ? 'active' : ''}`}
          onClick={() => setActiveTab('markers')}
        >
          <Layers size={15} />
          Markers <span className="tab-count">{markers.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'stems'}
          className={`tab-btn ${activeTab === 'stems' ? 'active' : ''}`}
          onClick={() => setActiveTab('stems')}
        >
          <Layers size={15} color="#38bdf8" />
          Mixer <span className="tab-count">{stems.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'candidate-shelf'}
          className={`tab-btn ${activeTab === 'candidate-shelf' ? 'active' : ''}`}
          onClick={() => setActiveTab('candidate-shelf')}
        >
          <Sparkles size={15} color="#f59e0b" />
          Analysis <span className="tab-count">{stagedCandidates.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sequence-preview'}
          className={`tab-btn ${activeTab === 'sequence-preview' ? 'active' : ''}`}
          onClick={() => setActiveTab('sequence-preview')}
        >
          <Clock size={15} />
          Sequence
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'validation-export'}
          className={`tab-btn ${activeTab === 'validation-export' ? 'active' : ''}`}
          onClick={() => setActiveTab('validation-export')}
        >
          <ShieldCheck size={15} />
          Export
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'beat-grid'}
          className={`tab-btn ${activeTab === 'beat-grid' ? 'active' : ''}`}
          onClick={() => setActiveTab('beat-grid')}
        >
          <Grid size={15} />
          Beat grid
        </button>
      </div>
    </div>
  );
}
