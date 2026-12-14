import { Sparkles } from 'lucide-react';
import { BeatGridPoint, ExportConfiguration } from '../../types/cueforge';
import { TimeSignature } from '../../core/metronome';
import { computeTimecodeTimestamp } from '../../core/timecodeMath';

export interface BeatGridTabProps {
  beatGrid: BeatGridPoint[];
  bpm: number;
  config: ExportConfiguration;
  handleBpmChange: (newBpm: number) => void;
  handlePromoteBeatGridPoint: (point: BeatGridPoint) => void;
  handleTimeSignatureChange: (beats: number, unit: number) => void;
  timeSignature: TimeSignature;
}

export function BeatGridTab({ beatGrid, bpm, config, handleBpmChange, handlePromoteBeatGridPoint, handleTimeSignatureChange, timeSignature }: BeatGridTabProps) {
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
          <strong style={{ color: 'var(--text-primary)' }}>
            Mandatory Rule — Beat Grids Are Never Auto-Exported:
          </strong>{' '}
          These {beatGrid.length} beat grid points are generated at {bpm} BPM ({timeSignature.beats}/{timeSignature.unit}) for visual alignment only and produce <strong>0 cues</strong> unless you explicitly promote a beat into a confirmed Marker.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Grid BPM:</span>
          <input
            type="number"
            min={30}
            max={300}
            value={bpm}
            onChange={(e) => handleBpmChange(Number(e.target.value))}
            style={{ width: '70px' }}
          />
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Time Sig:</span>
          <input
            type="number"
            min={1}
            max={16}
            value={timeSignature.beats}
            onChange={(e) => handleTimeSignatureChange(Number(e.target.value), timeSignature.unit)}
            style={{ width: '50px' }}
          />
          <span>/</span>
          <select
            value={timeSignature.unit}
            onChange={(e) => handleTimeSignatureChange(timeSignature.beats, Number(e.target.value))}
            style={{ padding: '0.2rem' }}
          >
            <option value={4}>4</option>
            <option value={8}>8</option>
          </select>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="beatgrid-table-caption"
        className="table-wrapper"
      >
        <table className="cue-table">
          <caption id="beatgrid-table-caption">
            Unconfirmed Musical Beat Grid Points
          </caption>
          <thead>
            <tr>
              <th>Bar . Beat</th>
              <th>Audio Timestamp (s)</th>
              <th>SMPTE Preview</th>
              <th>Export Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {beatGrid.slice(0, 64).map((gp) => {
              const smpte = computeTimecodeTimestamp(
                gp.timestampSeconds,
                config.frameRate,
                config.timecodeOffsetSeconds,
                config.latencyCompensationMs
              );
              return (
                <tr key={gp.id}>
                  <th scope="row" className="mono">
                    Bar {gp.bar} . {gp.beat}
                  </th>
                  <td className="mono">{gp.timestampSeconds.toFixed(3)}s</td>
                  <td className="mono">{smpte.formattedAbsoluteSmpte}</td>
                  <td>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                      Not a Marker (Excluded from Cues & Timecode)
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handlePromoteBeatGridPoint(gp)}
                    >
                      <Sparkles size={13} color="#f59e0b" />
                      Confirm as Marker (+1 Cue & +1 Event)
                    </button>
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
