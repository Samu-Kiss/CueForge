import { useEffect, useState } from 'react';
import type { TimecodeOutSettings, TimecodeOutStatus } from '../../core/playback/timecodeOutput';
import { isValidTimecodeHost } from '../../core/playback/timecodeOutput';

const STATUS_TEXT: Record<TimecodeOutStatus['kind'], string> = {
  off: 'Off',
  offline: 'Local server not running',
  error: 'Not sending',
  ready: 'Ready: sends while the song plays',
  sending: 'Sending',
};

export interface TimecodeOutPanelProps {
  settings: TimecodeOutSettings;
  setSettings: (next: TimecodeOutSettings) => void;
  status: TimecodeOutStatus;
  frameRate: number;
  offsetLabel: string;
}

/** Settings and live status of the Art-Net timecode CueForge sends to grandMA3. */
export function TimecodeOutPanel({ settings, setSettings, status, frameRate, offsetLabel }: TimecodeOutPanelProps) {
  const [host, setHost] = useState(settings.host);
  useEffect(() => setHost(settings.host), [settings.host]);
  const hostValid = isValidTimecodeHost(host);
  const commitHost = () => {
    if (hostValid && host.trim() !== settings.host) setSettings({ ...settings, host: host.trim() });
  };

  return (
    <div className="tc-out-panel">
      <label className="tc-out-row">
        <input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} />
        Send Art-Net timecode to grandMA3
      </label>
      <label className="tc-out-field">
        Destination IP
        <input
          type="text"
          className="mono"
          value={host}
          spellCheck={false}
          aria-invalid={!hostValid}
          onChange={(e) => setHost(e.target.value)}
          onBlur={commitHost}
          onKeyDown={(e) => { if (e.key === 'Enter') commitHost(); }}
        />
        <span className="field-hint">
          {hostValid
            ? 'The IP of the console, or of the interface MA3 onPC uses for Art-Net on this PC (127.0.0.1 if it listens there). A broadcast address such as 2.255.255.255 also works.'
            : 'Type an IP address like 192.168.1.20.'}
        </span>
      </label>
      <div className={`tc-out-status is-${status.kind}`} role="status">
        <span className={`tc-out-dot is-${status.kind}`} aria-hidden="true" />
        <span>
          {STATUS_TEXT[status.kind]}
          {status.timecode && status.kind !== 'off' && <span className="mono"> · {status.timecode}</span>}
        </span>
      </div>
      {status.message && status.kind !== 'off' && <p className="field-hint">{status.message}</p>}
      <p className="field-hint">
        {frameRate} fps from {offsetLabel}, as in the exported timecode show, on Art-Net stream ID 0. In grandMA3: Menu → DMX
        Protocols → Art-Net → Timecode, Enable Input, a row in Mode Input with Stream ID 0 and a Timecode Slot; then set that
        slot as the TC Slot of the timecode show.
      </p>
    </div>
  );
}
