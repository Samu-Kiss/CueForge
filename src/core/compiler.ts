import {
  CompiledCue,
  CompiledShow,
  CompiledTimecodeEvent,
  ExportConfiguration,
  Marker,
} from '../types/cueforge';
import { computeTimecodeTimestamp } from './timecodeMath';

/**
 * Compiles confirmed & enabled markers into a grandMA3 Sequence and synchronized Timecode Show.
 *
 * Enforces the core requirement:
 * - Markers are the single source of truth for both sequences and timecode events.
 * - Automatically generated beat grids are NOT included here (they live in BeatGridPoint[]).
 * - Every confirmed marker with `exportEnabled: true` is included regardless of its category
 *   (Structure, Hit, Effect, Note, Custom are NEVER silently excluded).
 * - Markers are sorted chronologically.
 * - Sequentially numbered cues (Cue 1 -> First marker, Cue 2 -> Second marker, ...).
 * - Each cue starts by Go (default), Time or Follow. Time and Follow cues get the trigger time that
 *   keeps their distance to the previous cue, and their event stays out of the timecode show
 *   (`inTimecode: false`) so they never fire twice. The first cue is always Go.
 * - 1-to-1 mapping: 1 Marker = 1 Cue = 1 compiled event targeting that Cue.
 */
export function compileShow(
  markers: Marker[],
  config: ExportConfiguration
): CompiledShow {
  const exportableMarkers: Marker[] = [];
  const excludedMarkers: Marker[] = [];

  for (const marker of markers) {
    if (marker.confirmed && marker.exportEnabled) {
      exportableMarkers.push(marker);
    } else {
      excludedMarkers.push(marker);
    }
  }

  // Sort all exportable markers chronologically (tie-break deterministically by ID)
  exportableMarkers.sort((a, b) => {
    if (a.timestampSeconds !== b.timestampSeconds) {
      return a.timestampSeconds - b.timestampSeconds;
    }
    return a.id.localeCompare(b.id);
  });

  const cues: CompiledCue[] = [];
  const events: CompiledTimecodeEvent[] = [];

  const token: 'Go+' | 'Goto' =
    config.executionMode === 'Goto(Status)' ? 'Goto' : 'Go+';

  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  exportableMarkers.forEach((marker, idx) => {
    const cueNumber = idx + 1; // Sequential 1-based numbering: Cue 1, Cue 2, ...
    const typedLabel = marker.label.trim() || `Cue ${cueNumber}`;
    const cleanLabel = config.uppercaseCueNames ? typedLabel.toUpperCase() : typedLabel;

    const previousMarker = idx > 0 ? exportableMarkers[idx - 1] : undefined;
    const previousCue = cues[idx - 1];
    const trigType = previousMarker ? marker.trigger ?? 'Go' : 'Go';
    const distance = previousMarker ? Math.max(0, marker.timestampSeconds - previousMarker.timestampSeconds) : 0;
    let trigTimeSeconds: number | undefined;
    let followLateSeconds: number | undefined;
    if (trigType === 'Time') trigTimeSeconds = round3(distance);
    if (trigType === 'Follow' && previousCue) {
      // grandMA3 starts the wait once the previous cue's whole transition (delay + longest fade) ends.
      const previousDuration = previousCue.cueDelay + Math.max(previousCue.cueFadeIn, previousCue.cueFadeOut ?? 0);
      trigTimeSeconds = round3(Math.max(0, distance - previousDuration));
      if (previousDuration > distance + 1e-6) followLateSeconds = round3(previousDuration - distance);
    }

    const cue: CompiledCue = {
      cueNumber,
      sourceMarkerId: marker.id,
      name: cleanLabel,
      category: marker.category,
      trigType,
      ...(trigTimeSeconds !== undefined ? { trigTimeSeconds } : {}),
      ...(followLateSeconds !== undefined ? { followLateSeconds } : {}),
      cueFadeIn: Math.max(0, marker.fadeInSeconds),
      cueFadeOut:
        marker.fadeOutSeconds !== undefined
          ? Math.max(0, marker.fadeOutSeconds)
          : undefined,
      cueDelay: Math.max(0, marker.delaySeconds),
      ...(marker.comment?.trim() ? { note: marker.comment.trim() } : {}),
    };

    const timing = computeTimecodeTimestamp(
      marker.timestampSeconds,
      config.frameRate,
      config.timecodeOffsetSeconds,
      config.latencyCompensationMs
    );

    const fadeOverrideSeconds =
      marker.eventFadeOverrideSeconds !== undefined
        ? marker.eventFadeOverrideSeconds
        : config.globalEventFadeOverrideSeconds;

    const event: CompiledTimecodeEvent = {
      eventIndex: cueNumber,
      sourceMarkerId: marker.id,
      label: cleanLabel,
      token,
      executionMode: config.executionMode,
      targetSequenceId: config.sequenceId,
      targetTrackGroupIndex: 1,
      targetTrackIndex: 1,
      cueDestinationNumber: cueNumber,
      cueDestinationName: cleanLabel,
      timing,
      fadeOverrideSeconds,
      inTimecode: trigType === 'Go',
    };

    cues.push(cue);
    events.push(event);
  });

  return {
    config,
    exportableMarkers,
    excludedMarkers,
    cues,
    events,
  };
}
