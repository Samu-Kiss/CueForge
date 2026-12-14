import type { Dispatch, SetStateAction } from 'react';
import { BeatGridPoint, MarkerCategory } from '../../types/cueforge';

export interface TimelineGridOptionsProps {
  beatGrid: BeatGridPoint[];
  setShowBeatGridOverlay: Dispatch<SetStateAction<boolean>>;
  setSnapToBeatGrid: Dispatch<SetStateAction<boolean>>;
  showBeatGridOverlay: boolean;
  snapToBeatGrid: boolean;
}

export function TimelineGridOptions({ beatGrid, setShowBeatGridOverlay, setSnapToBeatGrid, showBeatGridOverlay, snapToBeatGrid }: TimelineGridOptionsProps) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.5rem',
        fontSize: '0.75rem',
        color: 'var(--text-secondary)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
        <span>
          <strong>All Confirmed Categories Exported:</strong>
        </span>
        {(['Structure', 'Hit', 'Effect', 'Note', 'Custom'] as MarkerCategory[]).map((cat) => (
          <span key={cat} className={`cat-badge cat-${cat}`}>
            {cat}
          </span>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={snapToBeatGrid}
            onChange={(e) => setSnapToBeatGrid(e.target.checked)}
          />
          Snap Dragged Markers to Beat Grid
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={showBeatGridOverlay}
            onChange={(e) => setShowBeatGridOverlay(e.target.checked)}
          />
          Show Unconfirmed Beat Grid ({beatGrid.length} grid lines — never auto-exported as cues)
        </label>
      </div>
    </div>
  );
}
