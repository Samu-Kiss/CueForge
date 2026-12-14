import { BeatGridPoint } from '../../types/cueforge';
import { AudioStem } from '../../core/stemManager';
import { detailFromBuffer } from '../../core/waveformDetail';
import { TimelineViewport } from '../../core/timelineNavigation';
import { WaveformLaneCanvas } from './WaveformLaneCanvas';

/**
 * Renders an individual stem track lane canvas in the multitrack timeline.
 */
export function MultitrackLaneCanvas({
  stem,
  viewport,
  songDurationSeconds,
  beatGrid,
  showBeatGridOverlay,
  snappedBeatId,
  isLast,
}: {
  stem: AudioStem;
  viewport: TimelineViewport;
  songDurationSeconds: number;
  beatGrid: BeatGridPoint[];
  showBeatGridOverlay: boolean;
  snappedBeatId?: string;
  isLast: boolean;
}) {
  return (
    <WaveformLaneCanvas
      className="multitrack-lane-canvas"
      peaks={stem.waveformPeaks}
      detail={stem.audioBuffer ? detailFromBuffer(stem.audioBuffer) : undefined}
      color={stem.color + 'aa'}
      playedColor={stem.color}
      viewport={viewport}
      songDurationSeconds={songDurationSeconds}
      beatGrid={beatGrid}
      showBeatGridOverlay={showBeatGridOverlay}
      snappedBeatId={snappedBeatId}
      showTimeRuler={isLast}
    />
  );
}
