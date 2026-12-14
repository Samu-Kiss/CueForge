import { Magnet, Pause, Play, SkipBack, Timer } from 'lucide-react';
import { BeatGridPoint } from '../../types/cueforge';
import { LiveTimecodeConfig, useLiveTimecode } from './PlayheadContext';

/** Bar and beat at `seconds`: the last beat-grid point at or before it. */
export function barBeatAt(beatGrid: BeatGridPoint[], seconds: number): { bar: number; beat: number } | null {
  let lo = 0, hi = beatGrid.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (beatGrid[mid].timestampSeconds <= seconds + 1e-6) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found < 0 ? null : { bar: beatGrid[found].bar, beat: beatGrid[found].beat };
}

/** Big running timecode; only this part re-renders while playing. */
function LiveReadout({ config, beatGrid }: { config: LiveTimecodeConfig; beatGrid: BeatGridPoint[] }) {
  const timing = useLiveTimecode(config);
  const position = barBeatAt(beatGrid, timing.rawAudioSeconds);
  return (
    <div className="transport-readout">
      <span className="transport-timecode mono" aria-label="Timecode">{timing.formattedAbsoluteSmpte}</span>
      <span className="transport-sub mono">
        {timing.formattedRelative}
        {position && ` · Bar ${position.bar} · Beat ${position.beat}`}
        {` · ${config.frameRate} fps`}
      </span>
    </div>
  );
}

export interface TransportBarProps {
  beatGrid: BeatGridPoint[];
  config: LiveTimecodeConfig;
  isPlaying: boolean;
  metronomeEnabled: boolean;
  onReturn: () => void;
  onTogglePlay: () => void;
  setMetronomeEnabled: (enabled: boolean) => void;
  setSnapToBeatGrid: (enabled: boolean) => void;
  snapToBeatGrid: boolean;
}

/** Playback controls pinned to the bottom of the window, always in reach. */
export function TransportBar({ beatGrid, config, isPlaying, metronomeEnabled, onReturn, onTogglePlay, setMetronomeEnabled, setSnapToBeatGrid, snapToBeatGrid }: TransportBarProps) {
  return (
    <footer className="transport-bar" aria-label="Transport">
      <div className="transport-buttons">
        <button type="button" className="transport-icon" onClick={onReturn} aria-label="Back to start" title="Back to start">
          <SkipBack size={16} />
        </button>
        <button type="button" className="transport-play" onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`}>
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>
      </div>
      <LiveReadout config={config} beatGrid={beatGrid} />
      <span className="transport-divider" aria-hidden="true" />
      <button type="button" className="transport-toggle" aria-pressed={snapToBeatGrid}
        onClick={() => setSnapToBeatGrid(!snapToBeatGrid)} title="Snap dragged cues to the beat grid (hold Alt to bypass)">
        <Magnet size={14} /> Snap to beat
      </button>
      <button type="button" className="transport-toggle" aria-pressed={metronomeEnabled}
        onClick={() => setMetronomeEnabled(!metronomeEnabled)} title="Click on every beat while playing">
        <Timer size={14} /> Metronome
      </button>
      <span className="transport-hints">
        <kbd>Space</kbd> play <kbd>M</kbd> add cue <kbd>F2</kbd> rename <kbd>Ctrl + wheel</kbd> zoom <kbd>1–4</kbd> steps
      </span>
    </footer>
  );
}
