import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Radio, Scissors, Grid3x3, Magnet, Maximize2, Minus, Pause, Play, Plus, SkipBack, Timer, ZoomIn } from 'lucide-react';
import type { BeatGridPoint } from '../../types/cueforge';
import type { TimeSignature } from '../../core/metronome';
import type { TimelineViewport } from '../../core/timelineNavigation';
import { LiveTimecodeConfig, useLiveTimecode } from '../playback/PlayheadContext';
import { barBeatAt } from '../playback/barBeat';

export type SnapMode = 'off' | 'beat' | 'bar';

/** Running timecode and bar.beat; only this part re-renders while playing. */
function LiveReadout({ config, beatGrid }: { config: LiveTimecodeConfig; beatGrid: BeatGridPoint[] }) {
  const timing = useLiveTimecode(config);
  const position = barBeatAt(beatGrid, timing.rawAudioSeconds);
  return (
    <div className="daw-readout">
      <span className="daw-timecode mono" aria-label="Timecode">{timing.formattedAbsoluteSmpte}</span>
      <span className="daw-barbeat mono" aria-label="Bar and beat">
        {position ? `${position.bar}.${position.beat}` : '–.–'}
      </span>
    </div>
  );
}

/** A toolbar button that opens a small panel under it. */
function Popover({ label, title, children, active }: { label: ReactNode; title: string; children: ReactNode; active?: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="daw-popover" ref={rootRef}>
      <button type="button" className={`daw-btn${active ? ' is-on' : ''}`} aria-expanded={open} title={title} onClick={() => setOpen((v) => !v)}>{label}</button>
      {open && <div className="daw-popover-panel" role="dialog" aria-label={title}>{children}</div>}
    </div>
  );
}

export interface DawToolbarProps {
  beatGrid: BeatGridPoint[];
  bpm: number;
  config: LiveTimecodeConfig;
  hasBeatGrid: boolean;
  isPlaying: boolean;
  metronomeEnabled: boolean;
  onAddCue: () => void;
  onShortcuts: () => void;
  onToggleTrim: () => void;
  trimOpen: boolean;
  canTrim: boolean;
  onFit: () => void;
  onReturn: () => void;
  onTogglePlay: () => void;
  onZoom: (factor: number) => void;
  setMetronomeEnabled: (enabled: boolean) => void;
  setShowGrid: (show: boolean) => void;
  setSnapMode: (mode: SnapMode) => void;
  showGrid: boolean;
  snapMode: SnapMode;
  /** Tempo, signature, metronome volume and count-in. */
  tempoPanel: ReactNode;
  /** Art-Net timecode out to grandMA3: its settings panel and live state. */
  timecodeOut?: { panel: ReactNode; enabled: boolean; state: string };
  timeSignature: TimeSignature;
  viewport: TimelineViewport;
}

const SNAP_OPTIONS: { value: SnapMode; label: string; hint: string }[] = [
  { value: 'off', label: 'Off', hint: 'Playhead and cues move freely' },
  { value: 'beat', label: 'Beat', hint: 'Playhead and dragged cues land on the nearest beat' },
  { value: 'bar', label: 'Bar', hint: 'Playhead and dragged cues land on the nearest bar' },
];

/** Everything that drives the timeline, in one row right above the ruler. */
export function DawToolbar(props: DawToolbarProps) {
  const { viewport, snapMode } = props;
  return (
    <div className="daw-toolbar" role="toolbar" aria-label="Timeline">
      <div className="daw-group">
        <button type="button" className="daw-icon" onClick={props.onReturn} aria-label="Back to start" title="Back to start (Home)">
          <SkipBack size={15} />
        </button>
        <button type="button" className="daw-play" onClick={props.onTogglePlay}
          aria-label={props.isPlaying ? 'Pause' : 'Play'} title={`${props.isPlaying ? 'Pause' : 'Play'} (Space)`}>
          {props.isPlaying ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <LiveReadout config={props.config} beatGrid={props.beatGrid} />
        {props.timecodeOut && (
          <Popover title="Send timecode to grandMA3 (Art-Net)" active={props.timecodeOut.enabled} label={
            <><Radio size={14} aria-hidden="true" /><span>TC out</span><span className={`tc-out-dot is-${props.timecodeOut.state}`} aria-hidden="true" /></>
          }>
            {props.timecodeOut.panel}
          </Popover>
        )}
      </div>

      <div className="daw-group">
        <button type="button" className="daw-btn is-accent" onClick={props.onAddCue} title="Add a cue at the playhead (M)">
          <Plus size={14} aria-hidden="true" />Add cue
        </button>
        <button type="button" className="daw-btn" aria-expanded={props.trimOpen}
          title={props.canTrim ? 'Trim the start and end of the song' : 'Import audio to trim the song'}
          disabled={!props.canTrim} onClick={props.onToggleTrim}>
          <Scissors size={14} aria-hidden="true" />Trim
        </button>
      </div>

      <div className="daw-group" role="radiogroup" aria-label="Snap">
        <span className="daw-label"><Magnet size={13} aria-hidden="true" />Snap</span>
        <div className="daw-segmented">
          {SNAP_OPTIONS.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={(props.hasBeatGrid ? snapMode : 'off') === option.value}
              disabled={option.value !== 'off' && !props.hasBeatGrid}
              title={`${option.hint}${option.value === 'off' ? '' : ' (hold Alt while dragging to bypass)'} · S toggles`}
              onClick={() => props.setSnapMode(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="daw-group">
        <button type="button" className="daw-btn" aria-pressed={props.showGrid} onClick={() => props.setShowGrid(!props.showGrid)}
          title="Show bar and beat lines across the tracks (G)">
          <Grid3x3 size={14} aria-hidden="true" />Grid
        </button>
        <button type="button" className="daw-btn" aria-pressed={props.metronomeEnabled}
          onClick={() => props.setMetronomeEnabled(!props.metronomeEnabled)} title="Click on every detected beat while playing (C)">
          <Timer size={14} aria-hidden="true" />Metronome
        </button>
        <Popover title="Tempo and metronome" label={
          <span className="mono">{Math.round(props.bpm * 10) / 10} BPM · {props.timeSignature.beats}/{props.timeSignature.unit}</span>
        }>
          {props.tempoPanel}
        </Popover>
      </div>

      <div className="daw-group daw-zoom" aria-label="Zoom">
        <button type="button" className="daw-icon" onClick={() => props.onZoom(viewport.zoomFactor / 1.5)} aria-label="Zoom out" title="Zoom out (−)" disabled={viewport.zoomFactor <= 1.001}>
          <Minus size={14} />
        </button>
        <span className="daw-zoom-value mono" title="Zoom: + / − keys, or Ctrl or Alt + wheel over the timeline (zooms at the pointer). Scroll: Shift + wheel or middle-button drag">
          <ZoomIn size={12} aria-hidden="true" />{viewport.zoomFactor < 10 ? viewport.zoomFactor.toFixed(1) : Math.round(viewport.zoomFactor)}×
        </span>
        <button type="button" className="daw-icon" onClick={() => props.onZoom(viewport.zoomFactor * 1.5)} aria-label="Zoom in" title="Zoom in (+)">
          <Plus size={14} />
        </button>
        <button type="button" className="daw-btn" onClick={props.onFit} title="Show the whole song (0)" disabled={viewport.zoomFactor <= 1.001}>
          <Maximize2 size={13} aria-hidden="true" />Fit
        </button>
      </div>
      <div className="daw-group">
        <button type="button" className="daw-btn" onClick={props.onShortcuts} title="Keyboard shortcuts (?)" aria-haspopup="dialog">
          <Keyboard size={15} aria-hidden="true"/>Shortcuts
        </button>
      </div>
    </div>
  );
}
