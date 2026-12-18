// Timecode out: while CueForge plays, the local server (tools/analysis-server) sends Art-Net
// timecode (ArtTimeCode) so a grandMA3 timecode show follows the song. The browser cannot send
// UDP itself, so it reports the transport to POST /timecode and the server keeps the frames going.

import type { TimecodeFrameRate } from '../../types/cueforge';

export const TIMECODE_OUT_STORAGE_KEY = 'cueforge.timecodeOut';
/** How often the playing position is re-sent; the server extrapolates in between. */
export const TIMECODE_OUT_SYNC_MS = 250;

export interface TimecodeOutSettings {
  enabled: boolean;
  /** Where the Art-Net packets go: grandMA3's IP, 127.0.0.1 on this PC, or a broadcast address. */
  host: string;
}

export const DEFAULT_TIMECODE_OUT: TimecodeOutSettings = { enabled: false, host: '127.0.0.1' };

export interface TimecodeOutState {
  playing: boolean;
  /** Song position in seconds. */
  position: number;
  frameRate: TimecodeFrameRate;
  /** Added to the song position, as in the exported timecode show (3600 = 01:00:00:00). */
  offsetSeconds: number;
}

export interface TimecodeOutStatus {
  /** off: disabled · offline: no local server · error: the server could not send · ready / sending */
  kind: 'off' | 'offline' | 'error' | 'ready' | 'sending';
  timecode?: string;
  packets?: number;
  message?: string;
}

const HOST_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$|^[a-z0-9.-]+$/i;

export function isValidTimecodeHost(host: string): boolean {
  const value = host.trim();
  if (!HOST_PATTERN.test(value)) return false;
  if (/^[\d.]+$/.test(value)) return value.split('.').every((part) => Number(part) <= 255);
  return true;
}

export function loadTimecodeOutSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): TimecodeOutSettings {
  try {
    const raw = storage?.getItem(TIMECODE_OUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TIMECODE_OUT };
    const saved = JSON.parse(raw) as Partial<TimecodeOutSettings>;
    return {
      enabled: Boolean(saved.enabled),
      host: typeof saved.host === 'string' && isValidTimecodeHost(saved.host) ? saved.host.trim() : DEFAULT_TIMECODE_OUT.host,
    };
  } catch {
    return { ...DEFAULT_TIMECODE_OUT };
  }
}

export function saveTimecodeOutSettings(settings: TimecodeOutSettings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(TIMECODE_OUT_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // private mode or full storage: the setting just isn't remembered
  }
}

let lastSeq = 0;
/** Increasing across reports and page reloads, so the server drops a report that arrives late. */
function nextSeq(): number {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

/** The body POST /timecode expects. */
export function timecodeOutRequest(settings: TimecodeOutSettings, state: TimecodeOutState, seq = nextSeq()) {
  return {
    seq,
    enabled: settings.enabled,
    playing: settings.enabled && state.playing,
    position: Math.max(0, state.position),
    fps: state.frameRate,
    offset: Math.max(0, state.offsetSeconds),
    host: settings.host.trim(),
  };
}

export async function sendTimecodeOut(
  baseUrl: string,
  settings: TimecodeOutSettings,
  state: TimecodeOutState,
  fetchImpl: typeof fetch = fetch
): Promise<TimecodeOutStatus> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/timecode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(timecodeOutRequest(settings, state)),
    });
  } catch {
    return { kind: settings.enabled ? 'offline' : 'off', message: 'Start CueForge with CueForge.bat: the local server sends the timecode.' };
  }
  if (response.status === 404) {
    return { kind: 'offline', message: 'The local server is out of date: restart CueForge.bat.' };
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string | null; timecode?: string; packets?: number; playing?: boolean };
  if (!response.ok) return { kind: 'error', message: body.error ?? `Server answered ${response.status}` };
  if (!settings.enabled) return { kind: 'off' };
  if (body.error) return { kind: 'error', message: body.error, timecode: body.timecode, packets: body.packets };
  return { kind: state.playing ? 'sending' : 'ready', timecode: body.timecode, packets: body.packets };
}
