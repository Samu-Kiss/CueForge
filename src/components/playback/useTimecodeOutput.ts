import { useEffect, useRef, useState } from 'react';
import type { TimecodeFrameRate } from '../../types/cueforge';
import {
  TIMECODE_OUT_SYNC_MS,
  TimecodeOutSettings,
  TimecodeOutStatus,
  loadTimecodeOutSettings,
  saveTimecodeOutSettings,
  sendTimecodeOut,
} from '../../core/playback/timecodeOutput';

export interface UseTimecodeOutputOptions {
  baseUrl: string;
  isPlaying: boolean;
  position: () => number;
  frameRate: TimecodeFrameRate;
  offsetSeconds: number;
}

export interface TimecodeOutput {
  settings: TimecodeOutSettings;
  setSettings: (next: TimecodeOutSettings) => void;
  status: TimecodeOutStatus;
}

/**
 * Keeps the local server's Art-Net timecode in step with the transport: one report on every
 * play, pause and setting change, and one every TIMECODE_OUT_SYNC_MS while playing, which also
 * carries seeks.
 */
export function useTimecodeOutput({ baseUrl, isPlaying, position, frameRate, offsetSeconds }: UseTimecodeOutputOptions): TimecodeOutput {
  const [settings, setSettingsState] = useState<TimecodeOutSettings>(() => loadTimecodeOutSettings());
  const [status, setStatus] = useState<TimecodeOutStatus>({ kind: 'off' });
  const positionRef = useRef(position);
  positionRef.current = position;
  // Turning it off still tells the server once, so it stops right away.
  const wasEnabled = useRef(false);

  const setSettings = (next: TimecodeOutSettings) => {
    setSettingsState(next);
    saveTimecodeOutSettings(next);
  };

  useEffect(() => {
    if (!settings.enabled && !wasEnabled.current) {
      setStatus({ kind: 'off' });
      return;
    }
    wasEnabled.current = settings.enabled;
    let cancelled = false;
    let inFlight = false;
    const report = async () => {
      if (inFlight) return;
      inFlight = true;
      const next = await sendTimecodeOut(baseUrl, settings, {
        playing: isPlaying,
        position: positionRef.current(),
        frameRate,
        offsetSeconds,
      });
      inFlight = false;
      if (!cancelled) setStatus(next);
    };
    void report();
    if (!settings.enabled || !isPlaying) return () => { cancelled = true; };
    const timer = window.setInterval(() => void report(), TIMECODE_OUT_SYNC_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [baseUrl, settings, isPlaying, frameRate, offsetSeconds]);

  return { settings, setSettings, status };
}
