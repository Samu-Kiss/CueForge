import { LiveTimecodeConfig, useLiveTimecode } from './PlayheadContext';

/** The running song time; only this element re-renders while playing. */
export function LivePlaybackTime({ config, className }: { config: LiveTimecodeConfig; className?: string }) {
  const timing = useLiveTimecode(config);
  return (
    <span className={className} aria-label="Playback position">
      {timing.formattedRelative}
    </span>
  );
}
