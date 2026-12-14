import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { PlayheadStore, createPlayheadStore, quantizeSeconds } from '../../core/playback/playheadStore';
import { TimecodeTimestamp, TimecodeFrameRate } from '../../types/cueforge';
import { computeTimecodeTimestamp } from '../../core/timecodeMath';

const fallbackStore = createPlayheadStore();
export const PlayheadContext = createContext<PlayheadStore>(fallbackStore);

export function usePlayheadStore(): PlayheadStore {
  return useContext(PlayheadContext);
}

/**
 * Live playhead seconds. Pass `step` (e.g. one frame) so the component re-renders only
 * when the value it displays changes, not on every animation frame.
 */
export function usePlayheadSeconds(step = 0): number {
  const store = usePlayheadStore();
  const getSnapshot = useCallback(() => quantizeSeconds(store.get(), step), [store, step]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Runs `effect` with every playhead change, outside React rendering (for DOM/canvas updates). */
export function usePlayheadEffect(effect: (seconds: number) => void): void {
  const store = usePlayheadStore();
  const effectRef = useRef(effect);
  useLayoutEffect(() => {
    effectRef.current = effect;
    effect(store.get());
  });
  useEffect(() => store.subscribe((seconds) => effectRef.current(seconds)), [store]);
}

export interface LiveTimecodeConfig {
  frameRate: TimecodeFrameRate;
  timecodeOffsetSeconds: number;
  latencyCompensationMs: number;
}

/** Timecode of the live playhead, re-rendering once per timecode frame. */
export function useLiveTimecode(config: LiveTimecodeConfig): TimecodeTimestamp {
  const fps = Number(config.frameRate) || 30;
  const seconds = usePlayheadSeconds(1 / Math.ceil(fps * 4));
  return computeTimecodeTimestamp(seconds, config.frameRate, config.timecodeOffsetSeconds, config.latencyCompensationMs);
}
