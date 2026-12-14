import { TimecodeTimestamp } from '../../types/cueforge';
import { ExportConfiguration } from '../../types/cueforge';

export interface TimecodeReadoutProps {
  config: ExportConfiguration;
  playheadTiming: TimecodeTimestamp;
}

export function TimecodeReadout({ config, playheadTiming }: TimecodeReadoutProps) {
  return (
    <div className="timecode-readout-group">
      <div className="tc-readout-box">
        <span className="tc-readout-label">Relative Song Time</span>
        <span className="tc-readout-value relative mono">
          {playheadTiming.formattedRelative}
        </span>
      </div>
      <div className="tc-readout-box">
        <span className="tc-readout-label">
          Final Absolute SMPTE ({config.frameRate} fps)
        </span>
        <span className="tc-readout-value mono">
          {playheadTiming.formattedAbsoluteSmpte}
        </span>
      </div>
      <div className="tc-readout-box">
        <span className="tc-readout-label">MA3 Frame / Ticks</span>
        <span className="tc-readout-value mono" style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>
          F#{playheadTiming.totalFrames} ({playheadTiming.ma3InternalTicks}t)
        </span>
      </div>
    </div>
  );
}
