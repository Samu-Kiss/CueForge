/** Id of the cue running at `seconds`: the last one that starts at or before it. Cues off export are skipped. */
export function activeCueIdAt(
  cues: readonly { id: string; timestampSeconds: number; exportEnabled?: boolean }[],
  seconds: number
): string | null {
  let live: string | null = null;
  let liveTime = -Infinity;
  for (const cue of cues) {
    if (cue.exportEnabled === false) continue;
    if (cue.timestampSeconds <= seconds + 1e-3 && cue.timestampSeconds >= liveTime) {
      live = cue.id;
      liveTime = cue.timestampSeconds;
    }
  }
  return live;
}
