import type { MutableRefObject, Dispatch, SetStateAction } from 'react';
import { Bell, Clock, Volume2 } from 'lucide-react';
import { CountInMode } from '../../core/countIn';
import { MetronomeEngine, TimeSignature } from '../../core/metronome';

export interface TempoBarProps {
  bpm: number;
  countInMode: CountInMode;
  handleBpmChange: (newBpm: number) => void;
  handleTapTempo: () => void;
  handleTimeSignatureChange: (beats: number, unit: number) => void;
  metronomeEnabled: boolean;
  metronomeRef: MutableRefObject<MetronomeEngine>;
  metronomeVolume: number;
  setCountInMode: Dispatch<SetStateAction<CountInMode>>;
  setMetronomeEnabled: Dispatch<SetStateAction<boolean>>;
  setMetronomeVolume: Dispatch<SetStateAction<number>>;
  tapFeedback: { count: number; active: boolean; };
  timeSignature: TimeSignature;
}

export function TempoBar({ bpm, countInMode, handleBpmChange, handleTapTempo, handleTimeSignatureChange, metronomeEnabled, metronomeRef, metronomeVolume, setCountInMode, setMetronomeEnabled, setMetronomeVolume, tapFeedback, timeSignature }: TempoBarProps) {
  return (
    <>
    {/* Tempo, Time Signature & Metronome Control Bar */}
    <div className="tempo-transport-bar" aria-label="Tempo, Time Signature, and Metronome">
      {/* Tempo / BPM Input + Interactive Tap Tempo */}
      <div className="tempo-item">
        <Clock size={15} color="var(--accent-ma3)" />
        <span style={{ fontWeight: 600 }}>Tempo:</span>
        <input
          type="number"
          className="tempo-input"
          min="30"
          max="300"
          value={bpm}
          onChange={(e) => handleBpmChange(Number(e.target.value))}
          title="Song Tempo in Beats Per Minute (BPM)"
        />
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>BPM</span>

        {/* Interactive Tap Tempo Button */}
        <button
          type="button"
          className={`btn-tap-tempo ${tapFeedback.active ? 'active' : ''}`}
          onClick={handleTapTempo}
          title="Click or tap rhythmically to calculate BPM"
        >
          TAP {tapFeedback.count > 1 ? `(${tapFeedback.count})` : ''}
        </button>
      </div>

      {/* Time Signature */}
      <div className="tempo-item">
        <span style={{ fontWeight: 600 }}>Time Signature:</span>
        <input
          type="number"
          className="tempo-input"
          min="1"
          max="16"
          value={timeSignature.beats}
          onChange={(e) => handleTimeSignatureChange(Number(e.target.value), timeSignature.unit)}
          title="Beats per Measure (Numerator)"
        />
        <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>/</span>
        <select
          className="tempo-select"
          value={timeSignature.unit}
          onChange={(e) => handleTimeSignatureChange(timeSignature.beats, Number(e.target.value))}
          title="Beat Unit (Denominator)"
        >
          <option value={4}>4 (Quarter)</option>
          <option value={8}>8 (Eighth)</option>
        </select>

        {/* Quick Presets */}
        <div style={{ display: 'flex', gap: '0.25rem', marginLeft: '0.25rem' }}>
          {(['4/4', '3/4', '6/8', '2/4'] as const).map((sig) => {
            const [b, u] = sig.split('/').map(Number);
            const isActive = timeSignature.beats === b && timeSignature.unit === u;
            return (
              <button
                key={sig}
                type="button"
                className={`btn btn-sm ${isActive ? 'btn-accent' : ''}`}
                style={{ padding: '0.15rem 0.4rem', fontSize: '0.72rem' }}
                onClick={() => handleTimeSignatureChange(b, u)}
              >
                {sig}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pre-Roll / Count-In Selector */}
      <div className="tempo-item">
        <span style={{ fontWeight: 600 }}>Count-In:</span>
        <select
          className="tempo-select"
          value={countInMode}
          onChange={(e) => setCountInMode(e.target.value as CountInMode)}
          title="Pre-roll metronome count-in when pressing Play from 00:00.000"
        >
          <option value="off">Off</option>
          <option value="1bar">1 Bar</option>
          <option value="2bars">2 Bars</option>
        </select>
      </div>

      {/* Metronome Toggle & Volume */}
      <div className="tempo-item" style={{ marginLeft: 'auto' }}>
        <button
          type="button"
          className={`btn-metronome ${metronomeEnabled ? 'active' : ''}`}
          onClick={() => setMetronomeEnabled((m) => !m)}
          title="Toggle Metronome Audio Click during Playback (accents beat 1 according to Time Signature)"
        >
          <Bell size={14} color={metronomeEnabled ? '#fbbf24' : 'currentColor'} />
          Metronome: {metronomeEnabled ? 'ON' : 'OFF'}
        </button>

        <div
          style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginLeft: '0.35rem' }}
          title={`Metronome Volume: ${Math.round(metronomeVolume * 100)}%`}
        >
          <Volume2 size={13} color="var(--text-muted)" />
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={metronomeVolume}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setMetronomeVolume(v);
              metronomeRef.current.setVolume(v);
            }}
            style={{ width: '55px', height: '4px', accentColor: 'var(--accent-ma3)' }}
          />
        </div>

        <button
          type="button"
          className="btn btn-sm"
          style={{ padding: '0.2rem 0.45rem', fontSize: '0.72rem' }}
          onClick={() => {
            metronomeRef.current.playClick(true);
          }}
          title="Preview Metronome Click Sound (Beat 1 Downbeat)"
        >
          Test Click
        </button>
      </div>
    </div>
    </>
  );
}
