/**
 * Playhead position kept outside React state.
 *
 * During playback the position changes every animation frame. Pushing that through
 * React state re-rendered the whole App each frame, so subscribers read it here
 * instead and only the parts of the UI that show the time update.
 */
export type PlayheadListener = (seconds: number) => void;

export interface PlayheadStore {
  get(): number;
  set(seconds: number): void;
  subscribe(listener: PlayheadListener): () => void;
}

export function createPlayheadStore(initialSeconds = 0): PlayheadStore {
  let current = initialSeconds;
  const listeners = new Set<PlayheadListener>();
  return {
    get: () => current,
    set(seconds) {
      if (!Number.isFinite(seconds) || seconds === current) return;
      current = seconds;
      for (const listener of [...listeners]) listener(current);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Rounds a time down to a step so subscribers only re-render when the visible value changes. */
export function quantizeSeconds(seconds: number, step: number): number {
  if (!(step > 0)) return seconds;
  return Math.floor(seconds / step + 1e-9) * step;
}
