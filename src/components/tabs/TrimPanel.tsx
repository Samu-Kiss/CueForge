import { useState } from 'react';
import { Scissors, Undo2 } from 'lucide-react';
import type { TrimRange } from '../../core/audioTrim';

export interface TrimControls {
  duration: number;
  hasAudio: boolean;
  playhead: () => number;
  onTrim: (range: TrimRange) => void;
  canUndo: boolean;
  onUndo: () => void;
  message: string;
}

/** "1:05.25" or "65.25" → seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const clean = text.trim();
  const match = clean.match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/);
  if (!match) return null;
  const seconds = (match[1] ? Number(match[1]) * 60 : 0) + Number(match[2].replace(',', '.'));
  return Number.isFinite(seconds) ? seconds : null;
}

export const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

/** Cut the song to the part between two times: a count-in, silence or talk before or after it. */
export function TrimPanel({ duration, hasAudio, playhead, onTrim, canUndo, onUndo, message }: TrimControls) {
  const [start, setStart] = useState('0:00.00');
  const [end, setEnd] = useState<string | null>(null);
  const endText = end ?? formatTime(duration);
  const a = parseTime(start);
  const b = parseTime(endText);
  const error = a === null || b === null ? 'Write times as m:ss.ss or seconds.'
    : b > duration + 0.01 ? `The song is ${formatTime(duration)} long.`
    : b - a < 1 ? 'The end must come at least a second after the start.' : '';
  if (!hasAudio) return null;
  return (
    <section className="trim-panel" aria-label="Cut the song">
      <div className="trim-panel-head">
        <Scissors size={15} aria-hidden="true" />
        <strong>Cut the song</strong>
        <span>Keep only the part between two times. Cues, the beat grid and sections move with it. Your audio files are not changed.</span>
      </div>
      <div className="trim-panel-row">
        <label className="field-label">Start
          <input type="text" inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={a === null} />
        </label>
        <button type="button" className="btn btn-sm" onClick={() => setStart(formatTime(playhead()))}>Use playhead</button>
        <label className="field-label">End
          <input type="text" inputMode="decimal" value={endText} onChange={(e) => setEnd(e.target.value)} aria-invalid={b === null || b > duration + 0.01} />
        </label>
        <button type="button" className="btn btn-sm" onClick={() => setEnd(formatTime(playhead()))}>Use playhead</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={!!error || (a === 0 && b !== null && b >= duration - 0.01)}
          onClick={() => { if (a !== null && b !== null) { onTrim({ start: a, end: b }); setStart('0:00.00'); setEnd(null); } }}>
          <Scissors size={13} aria-hidden="true" /> Cut to this part
        </button>
        {canUndo && <button type="button" className="btn btn-sm" onClick={() => { onUndo(); setStart('0:00.00'); setEnd(null); }}><Undo2 size={13} aria-hidden="true" /> Undo cut</button>}
      </div>
      <p className="trim-panel-status" role="status">{error || message}</p>
    </section>
  );
}
