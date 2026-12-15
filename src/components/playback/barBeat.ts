import type { BeatGridPoint } from '../../types/cueforge';

/** Bar and beat at `seconds`: the last beat-grid point at or before it. */
export function barBeatAt(beatGrid: BeatGridPoint[], seconds: number): { bar: number; beat: number } | null {
  let lo = 0, hi = beatGrid.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (beatGrid[mid].timestampSeconds <= seconds + 1e-6) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found < 0 ? null : { bar: beatGrid[found].bar, beat: beatGrid[found].beat };
}
