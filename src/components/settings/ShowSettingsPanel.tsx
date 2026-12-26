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
    <section className="export-settings" aria-label="grandMA3 settings">
      <div className="zip-columns">
        <section className="zip-group">
          <h3>Show &amp; destinations</h3>
          <div className="zip-fields">
            <label className="field-label">
              Show name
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
            <label className="field-label">
              DataPool
              <input
                type="text"
                value={config.ma3DataPoolName ?? 'Default'}
                placeholder="Default"
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, ma3DataPoolName: e.target.value }))
                }
              />
            </label>
          </div>
          <div className="zip-fields zip-pool">
            <label className="field-label">
              Sequence ID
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
              Sequence name
              <input
                type="text"
                value={config.sequenceName}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, sequenceName: e.target.value }))
                }
              />
            </label>
          </div>
          {includeTimecode && (
            <div className="zip-fields zip-pool">
              <label className="field-label">
                Timecode ID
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
              <label className="field-label">
                Timecode name
                <input
                  type="text"
                  value={config.timecodeName}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, timecodeName: e.target.value }))
                  }
                />
              </label>
            </div>
          )}
          {includeTimecode && (
            <div className="zip-fields zip-pool">
              <label className="field-label" title="Timecode slot the show listens to (where your Art-Net, LTC or MIDI timecode comes in)">
                Timecode slot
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
          )}
          <div className="zip-options">
            <label className="zip-check">
              <input
                type="checkbox"
                checked={config.uppercaseCueNames ?? false}
                onChange={(e) => setConfig((prev) => ({ ...prev, uppercaseCueNames: e.target.checked }))}
              />
              Uppercase cue names
            </label>
            {includeTimecode && (
              <label className="zip-check">
                <input
                  type="checkbox"
                  checked={includeMarkerTrack}
                  onChange={(e) => setIncludeMarkerTrack(e.target.checked)}
                />
                Include marker track
              </label>
            )}
          </div>
        </section>
        <section className="zip-group">
          <h3>Timing &amp; playback</h3>
          <div className="zip-fields">
            <label className="field-label">
              Frame rate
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
                <option value={24}>24 fps</option>
                <option value={25}>25 fps</option>
                <option value={29.97}>29.97 fps (NTSC Drop)</option>
                <option value={30}>30 fps</option>
              </select>
            </label>
            <label className="field-label">
              Start (HH:MM:SS:FF)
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
            </label>
          </div>
          <div className="zip-fields">
            <label className="field-label">
              Latency (ms)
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
            </label>
            {includeTimecode && (
              <label className="field-label">
                Event fade (s)
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  placeholder="Use cue fade"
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
              </label>
            )}
          </div>
          <div className="zip-fields">
            {includeTimecode && (
              <label className="field-label">
                Event trigger
                <select
                  value={config.executionMode}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      executionMode: e.target.value as TimecodeExecutionMode,
                    }))
                  }
                >
                  <option value="Goto(Status)">Goto (Status)</option>
                  <option value="Go+">Go+</option>
                </select>
              </label>
            )}
            {includeCueAppearances && (
              <label className="field-label">
                First appearance ID
                <input
                  type="number"
                  min={1}
                  value={baseAppearancePoolId}
                  onChange={(e) =>
                    setBaseAppearancePoolId(Math.max(1, parseInt(e.target.value || '1', 10)))
                  }
                />
              </label>
            )}
          </div>
          <p className="zip-hint">LTC audio uses the selected frame rate and start time. Download it separately.</p>
        </section>
      </div>
    </section>
  );
}
