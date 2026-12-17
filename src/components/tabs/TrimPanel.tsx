import { useEffect, useState } from 'react';
import { Scissors, Undo2 } from 'lucide-react';
import type { TrimRange } from '../../core/audioTrim';

export interface TrimControls {
  editor: ReturnType<typeof useTrimRange>;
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
  const ms = Math.round(seconds * 1000);
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, '0').replace(/0$/, '')}`;
};

export function useTrimRange(duration: number, projectId: string, open: boolean) {
  const [start, setStart] = useState('0:00.00');
  const [end, setEnd] = useState<string | null>(null);
  const endText = end ?? formatTime(duration);
  const a = parseTime(start);
  const b = parseTime(endText);
  const error = a === null || b === null ? 'Write times as m:ss.sss or seconds.'
    : b > duration + 0.01 ? `The song is ${formatTime(duration)} long.`
    : b - a < 1 ? 'The end must come at least a second after the start.' : '';
  function reset() { setStart('0:00.00'); setEnd(null); }
  useEffect(reset, [duration, projectId, open]);
  const left = Math.max(0, Math.min(a ?? 0, duration - 1));
  const right = Math.min(duration, Math.max(b ?? duration, left + 1));
  function move(edge: 'start' | 'end', time: number) {
    if (edge === 'start') setStart(formatTime(Math.max(0, Math.min(time, right - 1))));
    else setEnd(formatTime(Math.min(duration, Math.max(time, left + 1))));
  }
  return { start, setStart, endText, setEnd, a, b, error, reset, handles: { start:left, end:right, move } };
}

export function TrimPanel({ editor, duration, hasAudio, playhead, onTrim, canUndo, onUndo, message }: TrimControls) {
  const {start, setStart, endText, setEnd, a, b, error, reset} = editor;
  if (!hasAudio) return null;
  return (
    <section className="trim-panel" aria-label="Cut the song">
      <div className="trim-panel-head">
        <Scissors size={15} aria-hidden="true" />
        <strong>Cut the song</strong>
        <span>Drag IN and OUT on the waveform. Shaded audio will be excluded. Hold Alt for free movement. Original files stay intact.</span>
      </div>
      <div className="trim-panel-row">
        <label className="field-label">Start
          <input type="text" inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={a === null} />
        </label>
        <button type="button" className="btn btn-sm" onClick={() => setStart(formatTime(playhead()))}>Set start here</button>
        <label className="field-label">End
          <input type="text" inputMode="decimal" value={endText} onChange={(e) => setEnd(e.target.value)} aria-invalid={b === null || b > duration + 0.01} />
        </label>
        <button type="button" className="btn btn-sm" onClick={() => setEnd(formatTime(playhead()))}>Set end here</button>
        <button type="button" className="btn btn-sm" onClick={reset}>Reset range</button>
        <strong aria-live="polite">{!error && a !== null && b !== null && 'Keep ' + formatTime(b-a)}</strong>
        <button type="button" className="btn btn-sm btn-primary" disabled={!!error || (a === 0 && b !== null && b >= duration - 0.01)}
          onClick={() => { if (a !== null && b !== null) { onTrim({ start: a, end: b }); setStart('0:00.00'); setEnd(null); } }}>
          <Scissors size={13} aria-hidden="true" /> Apply trim
        </button>
        {canUndo && <button type="button" className="btn btn-sm" onClick={() => { onUndo(); setStart('0:00.00'); setEnd(null); }}><Undo2 size={13} aria-hidden="true" /> Undo cut</button>}
      </div>
      <p className="trim-panel-status" role="status">{error || message}</p>
    </section>
  );
}
