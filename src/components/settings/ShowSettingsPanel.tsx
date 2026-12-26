import type { Dispatch, SetStateAction } from 'react';
import { ExportConfiguration, TimecodeExecutionMode, TimecodeFrameRate } from '../../types/cueforge';
import { formatSecondsToSmpte, parseSmpteOffsetToSeconds } from '../../core/timecodeMath';

export interface ShowSettingsPanelProps {
  baseAppearancePoolId: number;
  config: ExportConfiguration;
  includeCueAppearances: boolean;
  includeMarkerTrack: boolean;
  includeTimecode: boolean;
  setBaseAppearancePoolId: Dispatch<SetStateAction<number>>;
  setConfig: Dispatch<SetStateAction<ExportConfiguration>>;
  setIncludeMarkerTrack: Dispatch<SetStateAction<boolean>>;
  setSmpteOffsetInput: Dispatch<SetStateAction<string>>;
  smpteOffsetInput: string;
}

export function ShowSettingsPanel({ baseAppearancePoolId, config, includeCueAppearances, includeMarkerTrack, includeTimecode, setBaseAppearancePoolId, setConfig, setIncludeMarkerTrack, setSmpteOffsetInput, smpteOffsetInput }: ShowSettingsPanelProps) {
  return (
            <section className="export-settings" aria-labelledby="export-settings-title">
    <h3 id="export-settings-title" className="export-settings-title">grandMA3 settings</h3><div>
              <div className="form-stack">
                <label className="field-label">
                  Song / Show Identifier
                  <input
                    type="text"
                    value={config.songTitle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        songTitle: e.target.value,
                      }))
                    }
                  />
                </label>

                <div className="form-row-2">
                  <label className="field-label">
                    MA3 Sequence ID
                    <input
                      type="number"
                      min={1}
                      value={config.sequenceId}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          sequenceId: Math.max(1, parseInt(e.target.value || '1', 10)),
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    Sequence Name
                    <input
                      type="text"
                      value={config.sequenceName}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, sequenceName: e.target.value }))
                      }
                    />
                  </label>
                </div>

                <label className="field-label">
                  MA3 DataPool
                  <input
                    type="text"
                    value={config.ma3DataPoolName ?? 'Default'}
                    placeholder="Default"
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, ma3DataPoolName: e.target.value }))
                    }
                  />
                  <span className="field-hint">
                    DataPool that holds the Sequence. The timecode track targets ShowData.DataPools.{(config.ma3DataPoolName ?? '').trim() || 'Default'}.Sequences.
                  </span>
                </label>

                <div className="form-row-2">
                  <label className="field-label">
                    MA3 Timecode ID
                    <input
                      type="number"
                      min={1}
                      value={config.timecodeId}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          timecodeId: Math.max(1, parseInt(e.target.value || '1', 10)),
                        }))
                      }
                    />
                  </label>
                  <label className="field-label" title="Timecode slot the show listens to (where your Art-Net, LTC or MIDI timecode comes in)">
                    MA3 Timecode Slot
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={config.timecodeSlot ?? 1}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          timecodeSlot: Math.min(16, Math.max(1, parseInt(e.target.value || '1', 10))),
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="form-row-2">
                  <label className="field-label">
                    Timecode Show Name
                    <input
                      type="text"
                      value={config.timecodeName}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, timecodeName: e.target.value }))
                      }
                    />
                  </label>
                </div>

                <div className="form-row-2">
                  <label className="field-label">
                    Target Macro Pool ID
                    <input
                      type="number"
                      min={1}
                      value={config.macroId}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          macroId: Math.max(1, parseInt(e.target.value || '1', 10)),
                        }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    Frame Rate (SMPTE)
                    <select
                      value={config.frameRate}
                      onChange={(e) => {
                        const fps = Number(e.target.value) as TimecodeFrameRate;
                        setConfig((prev) => ({ ...prev, frameRate: fps }));
                        setSmpteOffsetInput(
                          formatSecondsToSmpte(config.timecodeOffsetSeconds, fps)
                        );
                      }}
                    >
                      <option value={24}>24 fps (Film)</option>
                      <option value={25}>25 fps (PAL / Europe)</option>
                      <option value={29.97}>29.97 fps (NTSC Drop)</option>
                      <option value={30}>30 fps (SMPTE Non-Drop)</option>
                    </select>
                  </label>
                </div>

                <label className="field-label">
                  Timecode Start Offset (HH:MM:SS:FF)
                  <input
                    type="text"
                    className="mono"
                    value={smpteOffsetInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSmpteOffsetInput(val);
                      const parsedSec = parseSmpteOffsetToSeconds(val, config.frameRate);
                      setConfig((prev) => ({ ...prev, timecodeOffsetSeconds: parsedSec }));
                    }}
                  />
                  <span className="field-hint">
                    Offset in seconds: {config.timecodeOffsetSeconds.toFixed(3)}s (No unconfigured offset added)
                  </span>
                </label>

                <div className="form-row-2">
                  <label className="field-label">
                    Latency Comp. (ms)
                    <input
                      type="number"
                      step={5}
                      value={config.latencyCompensationMs}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          latencyCompensationMs: Number(e.target.value || 0),
                        }))
                      }
                    />
                    <span className="field-hint">Global shift (+/- ms)</span>
                  </label>

                  <label className="field-label">
                    Event Fade Override (s)
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      placeholder="Use Cue Fade"
                      value={
                        config.globalEventFadeOverrideSeconds !== undefined
                          ? config.globalEventFadeOverrideSeconds
                          : ''
                      }
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        setConfig((prev) => ({
                          ...prev,
                          globalEventFadeOverrideSeconds:
                            raw === '' ? undefined : Math.max(0, Number(raw)),
                        }));
                      }}
                    />
                    <span className="field-hint">Optional TC override</span>
                  </label>
                </div>

                <label className="field-label">
                  Timecode Event Execution Mode
                  <select
                    value={config.executionMode}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        executionMode: e.target.value as TimecodeExecutionMode,
                      }))
                    }
                  >
                    <option value="Goto(Status)">Goto with Explicit CueDestination (Default)</option>
                    <option value="Go+">Go+ with Explicit CueDestination</option>
                  </select>
                  <span className="field-hint">
                    Target-specific events ensure the right cue triggers even when scrubbing timeline.
                  </span>
                </label>

                {(includeCueAppearances || includeTimecode) && <div
                  style={{
                    padding: '0.65rem',
                    borderRadius: 'var(--radius-panel)',
                    background: 'var(--bg-panel-elevated)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--accent-ma3)' }}>
                    grandMA3 2.5.x Show Integration Extras
                  </span>

                  {includeCueAppearances && (
                    <label className="field-label" style={{ marginTop: '0.15rem' }}>
                      Base Appearance Pool ID
                      <input
                        type="number"
                        min={1}
                        value={baseAppearancePoolId}
                        onChange={(e) =>
                          setBaseAppearancePoolId(Math.max(1, parseInt(e.target.value || '1', 10)))
                        }
                        style={{ width: '100%' }}
                      />
                      <span className="field-hint">
                        Pool IDs {baseAppearancePoolId}..{baseAppearancePoolId + 4} (Structure, Hit, Effect, Note, Custom)
                      </span>
                    </label>
                  )}

                  {includeTimecode && <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={includeMarkerTrack}
                      onChange={(e) => setIncludeMarkerTrack(e.target.checked)}
                    />
                    Generate Timecode MarkerTrack Visual Ribbons
                  </label>}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', cursor: 'pointer' }}
                    title="Cue names go to grandMA3 in capitals. Your names stay as you typed them here.">
                    <input
                      type="checkbox"
                      checked={config.uppercaseCueNames ?? false}
                      onChange={(e) => setConfig((prev) => ({ ...prev, uppercaseCueNames: e.target.checked }))}
                    />
                    Cue names in CAPITALS
                  </label>
                </div>}

                <div
                  style={{
                    padding: '0.65rem',
                    borderRadius: 'var(--radius-panel)',
                    background: config.allowOverwriteExistingObjects
                      ? 'rgba(245, 158, 11, 0.12)'
                      : 'rgba(16, 185, 129, 0.1)',
                    border: `1px solid ${
                      config.allowOverwriteExistingObjects
                        ? 'rgba(245, 158, 11, 0.35)'
                        : 'rgba(16, 185, 129, 0.3)'
                    }`,
                  }}
                >
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.5rem',
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={config.allowOverwriteExistingObjects}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          allowOverwriteExistingObjects: e.target.checked,
                        }))
                      }
                      style={{ marginTop: '0.2rem' }}
                    />
                    <span>
                      <strong>Authorize Overwrite of Existing MA3 Objects</strong>
                      <div className="field-hint" style={{ marginTop: '0.2rem' }}>
                        When unchecked (default), the macro checks if Sequence {config.sequenceId} or Timecode {config.timecodeId} exists and stops safely without overwriting.
                      </div>
                    </span>
                  </label>
                </div>

              </div>
            </div></section>
  );
}
