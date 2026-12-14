import { CompiledCue, Marker, TimecodeFrameRate } from '../../types/cueforge';
import { computeCueMonitorStatus } from '../../core/cueStatusMonitor';
import { usePlayheadSeconds } from '../playback/PlayheadContext';

export interface CueMonitorHudProps {
  cues: CompiledCue[];
  markers: Marker[];
  frameRate: TimecodeFrameRate;
  isPlaying: boolean;
}

export function CueMonitorHud({ cues, markers, frameRate, isPlaying }: CueMonitorHudProps) {
  // Re-renders once per timecode frame, which is what the countdown displays.
  const playheadSeconds = usePlayheadSeconds(1 / Math.ceil(Number(frameRate) || 30));
  const cueMonitorStatus = computeCueMonitorStatus(cues, markers, playheadSeconds, frameRate);
  return (
    <div
      className={`cue-monitor-hud ${cueMonitorStatus.isTriggerMoment && isPlaying ? 'cue-monitor-flash' : ''}`}
      aria-label="Live grandMA3 Cue Status Monitor"
    >
      <div className="cue-monitor-active">
        <span className="cue-monitor-badge">
          {cueMonitorStatus.activeCue ? `CUE ${cueMonitorStatus.activeCue.cueNumber}` : 'STANDBY'}
        </span>
        <div>
          <div className="cue-monitor-title">
            {cueMonitorStatus.activeCue ? cueMonitorStatus.activeCue.name : 'Waiting for Cue 1...'}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            {cueMonitorStatus.activeCue ? (
              <>
                <span
                  className={`cat-badge cat-${cueMonitorStatus.activeCue.category}`}
                  style={{ padding: '0.1rem 0.35rem', fontSize: '0.66rem', marginRight: '0.4rem' }}
                >
                  {cueMonitorStatus.activeCue.category}
                </span>
                Trigger: <span className="mono">{cueMonitorStatus.activeCue.timestampSeconds.toFixed(2)}s</span> • Fade: <span className="mono">{cueMonitorStatus.activeCue.fadeInSeconds}s</span>
              </>
            ) : (
              'Playhead before first confirmed cue'
            )}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-end' }}>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Fade Progress: {Math.round(cueMonitorStatus.fadeProgress * 100)}%
          </span>
          <div className="cue-monitor-fade-bar">
            <div
              className="cue-monitor-fade-fill"
              style={{ width: `${Math.round(cueMonitorStatus.fadeProgress * 100)}%` }}
            />
          </div>
        </div>

        <div className="cue-monitor-next">
          {cueMonitorStatus.nextCue ? (
            <div>
              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Next: </span>
              <strong style={{ color: 'var(--accent-ma3)' }}>Q{cueMonitorStatus.nextCue.cueNumber}</strong> ({cueMonitorStatus.nextCue.name})
              <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--accent-cyan)' }}>
                T - {cueMonitorStatus.countdownSeconds.toFixed(2)}s ({cueMonitorStatus.countdownFrames} frames)
              </div>
            </div>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>End of Cue List</span>
          )}
        </div>
      </div>
    </div>
  );
}
