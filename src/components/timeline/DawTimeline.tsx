import { formatTime } from '../tabs/TrimPanel';
import { tintFor } from '../../core/trackColors';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type MutableRefObject, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { AudioLines, Plus, Volume2, Trash2, X } from 'lucide-react';
import { BeatGridPoint, ExportConfiguration, Marker } from '../../types/cueforge';
import { CountInMode, getCountInBeatInfo } from '../../core/countIn';
import { AudioStem } from '../../core/stemManager';
import { TimeSignature } from '../../core/metronome';
import { detailFromBuffer, WaveformDetail } from '../../core/waveformDetail';
import { TimelineViewport, ensureTimeVisibleInViewport, panViewport, nudgeMarkerTimestamp, snapPlayhead, snapTimeToBeatGrid, timeToViewportPercent, viewportRatioToTime } from '../../core/timelineNavigation';
import { CATEGORY_COLORS } from '../categoryColors';
import { WaveformLaneCanvas } from '../waveform/WaveformLaneCanvas';
import { PlayheadCursor } from '../playback/PlayheadCursor';
import { BarRuler } from './BarRuler';
import { TimelineScrollbar } from './TimelineScrollbar';
import type { SnapMode } from './DawToolbar';
import { clickMode, type ClickMode } from '../../core/cueSelection';
import { ContextMenu, type ContextMenuState } from '../common/ContextMenu';

export interface DawTimelineProps {
  audioFileName: string;
  beatGrid: BeatGridPoint[];
  beginScrub: () => void;
  cancelCountIn: () => void;
  compiledByMarkerId: Map<string, { cueNumber: number; eventIndex: number; token: string; relativeTime: string; absoluteSmpte: string; ma3Time: string; totalFrames: number; }>;
  config: ExportConfiguration;
  countInMode: CountInMode;
  countInState: { active: boolean; currentBeatIndex: number; } | null;
  draggingMarkerState: { markerId: string; snappedBeat: BeatGridPoint | null; } | null;
  dragPointerRef: MutableRefObject<{ markerId: string; pointerId: number; offsetX: number; startClientX: number; hasExceededThreshold: boolean; } | null>;
  endScrub: () => void;
  handleStemUpload: (e: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleStemVolumeChange: (stemId: string, volume: number) => void;
  handleToggleStemMute: (stemId: string) => void;
  handleToggleStemSolo: (stemId: string) => void;
  isAnalyzingStems: boolean;
  markers: Marker[];
  masterDetail?: WaveformDetail;
  /** Number of detected song sections (shown in the Structure header). */
  sectionCount: number;
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  setDraggingMarkerState: Dispatch<SetStateAction<{ markerId: string; snappedBeat: BeatGridPoint | null; } | null>>;
  setViewport: Dispatch<SetStateAction<TimelineViewport>>;
  showBeatGridOverlay: boolean;
  snapMode: SnapMode;
  stems: AudioStem[];
  /** Sections strip and suggested cues; positioned into the Structure and Cues lanes by CSS. */
  trim?: { start:number; end:number; move:(edge:'start'|'end',time:number)=>void };
  suggestionLayer?: ReactNode;
  suggestionCount: number;
  suppressNextWaveformClickRef: MutableRefObject<boolean>;
  timeSignature: TimeSignature;
  updateMarker: (id: string, patch: Partial<Marker>) => void;
  viewport: TimelineViewport;
  waveformContainerRef: MutableRefObject<HTMLDivElement | null>;
  waveformPeaks: number[];
  /** Shows the cue in the Review & edit list (from the right-click menu). */
  onRenameMarker?: (markerId: string) => void;
  onDeleteMarker?: (markerId: string) => void;
  /** Adds a cue at a time (right-click on an empty part of the timeline). */
  onAddCueAt?: (seconds: number) => void;
  /** Copy and paste (Ctrl+C / Ctrl+V); clipSize is how many cues are on the clipboard. */
  clipSize?: number;
  onCopyCue?: (markerId: string) => void;
  onDuplicateCue?: (markerId: string) => void;
  onPasteAt?: (seconds: number) => void;
  /** DAW selection: click, Ctrl+click, Shift+click, and a marquee drag. */
  onSelectCue?: (markerId: string, mode: ClickMode) => void;
  onSelectRange?: (fromSeconds: number, toSeconds: number, add: boolean) => void;
  /** Moves several cues at once (dragging one of the selected cues). */
  /** The middle-button hand pan started (true) or ended (false): page-follow waits meanwhile. */
  onHandPan?: (active: boolean) => void;
  onMoveMarkers?: (moves: { id: string; timestampSeconds: number }[], gesture?: string) => void;
  onSelectMarker?: (markerId: string) => void;
  /** Highlight the flag of the focused cue. */
  focusedMarkerId?: string | null;
  /** Colour of a cue's flag (its section's colour, or its category's). */
  cueColor?: (marker: Marker) => string;
  onRenameStem?: (stemId: string, name: string) => void;
  /** Cues picked for a bulk action (Shift/Ctrl/Cmd-click a flag). */
  selectedMarkerIds?: Set<string>;
  onToggleSelect?: (markerId: string) => void;
  onDeleteSelected?: () => void;
  onClearSelection?: () => void;
  /** How many cues the last delete removed; offers Undo while above 0. */
  lastDeletedCount?: number;
  onUndoDelete?: () => void;
}

const MASTER_COLOR = { color: '#8c939b', played: '#dde1e5' };
/** Stems share one neutral grey so section and cue colours stay the only colour on the timeline. */
/**
 * The DAW-style timeline: a ruler with bars and beats, a Structure lane, a Cues lane and one row
 * per track. Each row has its header (name, mute, solo, volume) on the left and its waveform on
 * the right, so tracks, grid lines, cues and the playhead all share one time axis.
 */
export function DawTimeline(props: DawTimelineProps) {
  const { beatGrid, beginScrub, cancelCountIn, compiledByMarkerId, config, countInMode, countInState, draggingMarkerState, dragPointerRef, endScrub,
    markers, masterDetail, seekPlayheadTo, setDraggingMarkerState, setViewport, showBeatGridOverlay, snapMode, stems,
    suppressNextWaveformClickRef, timeSignature, updateMarker, viewport, waveformContainerRef, waveformPeaks, suggestionLayer,
    onRenameMarker, onSelectMarker, focusedMarkerId, onDeleteMarker } = props;
  // A cue renamed in place on its flag (double-click, F2 or Enter), and the right-click menu.
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // Middle-button drag pans the timeline like a hand tool; the browser's own autoscroll is suppressed.
  const handPan = useRef<{ pointerId: number; startX: number; start: TimelineViewport; width: number } | null>(null);
  const [handPanning, setHandPanning] = useState(false);
  // Marquee: drag in the Cues lane, or Ctrl/Shift + drag anywhere empty, selects the cues inside.
  const marqueeRef = useRef<{ pointerId: number; startX: number; startY: number; startTime: number; add: boolean; moved: boolean } | null>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // Dragging one of several selected cues moves them all; the times they started from.
  const groupDragRef = useRef<{ markerId: string; origin: Map<string, number>; modifier: boolean; moved: boolean; gesture: string } | null>(null);
  const endHandPan = (el: HTMLElement, pointerId: number) => {
    if (handPan.current?.pointerId !== pointerId) return false;
    handPan.current = null;
    setHandPanning(false);
    props.onHandPan?.(false);
    if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
    return true;
  };
  const [cueMenu, setCueMenu] = useState<ContextMenuState | null>(null);
  const commitRename = (marker: Marker, typed: string) => {
    setRenamingId(null);
    // Clearing the name gives back the one the analysis chose.
    const label = typed.trim() || marker.analysisLabel || marker.label;
    if (label !== marker.label) updateMarker(marker.id, { label });
  };
  const openCueMenu = (marker: Marker, x: number, y: number, cueNumber?: number) => {
    onSelectMarker?.(marker.id);
    const restorable = !!marker.analysisLabel && marker.analysisLabel !== marker.label;
    setCueMenu({
      x, y,
      title: `${cueNumber ? `Q${cueNumber} · ` : ''}${marker.label}`,
      items: [
        { label: 'Rename', hint: 'F2', onSelect: () => setRenamingId(marker.id) },
        { label: restorable ? `Restore analysis name “${marker.analysisLabel}”` : 'Restore analysis name', disabled: !restorable,
          onSelect: () => updateMarker(marker.id, { label: marker.analysisLabel! }) },
        { label: 'Jump here', onSelect: () => seekPlayheadTo(marker.timestampSeconds, true) },
        ...(props.onCopyCue ? [{ label: props.selectedMarkerIds?.has(marker.id) && props.selectedMarkerIds.size > 1 ? `Copy ${props.selectedMarkerIds.size} cues` : 'Copy', hint: 'Ctrl+C', onSelect: () => props.onCopyCue!(marker.id) }] : []),
        ...(props.onDuplicateCue ? [{ label: 'Duplicate', hint: 'Ctrl+D', onSelect: () => props.onDuplicateCue!(marker.id) }] : []),
        { label: marker.exportEnabled ? 'Leave out of export' : 'Include in export', onSelect: () => updateMarker(marker.id, { exportEnabled: !marker.exportEnabled }) },
        ...(onRenameMarker ? [{ label: 'Show in cue list', onSelect: () => onRenameMarker(marker.id) }] : []),
        ...(onDeleteMarker ? [{ label: 'Delete', hint: 'Del', danger: true, onSelect: () => onDeleteMarker(marker.id) }] : []),
      ],
    });
  };
  const stemDetails = useRef(new WeakMap<AudioBuffer, WaveformDetail>());
  const detailFor = (stem: AudioStem) => {
    if (!stem.audioBuffer) return undefined;
    let detail = stemDetails.current.get(stem.audioBuffer);
    if (!detail) { detail = detailFromBuffer(stem.audioBuffer); stemDetails.current.set(stem.audioBuffer, detail); }
    return detail;
  };
  const { trim } = props;
  const percent = (time:number) => 100 * (time - viewport.startSeconds) / viewport.visibleDurationSeconds;
  const pointerTime = (clientX: number, element: HTMLElement, altKey: boolean) => {
    const rect = element.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    const time = viewportRatioToTime(ratio, viewport, config.songDurationSeconds);
    return snapPlayhead(time, beatGrid, snapMode, config.songDurationSeconds, altKey);
  };
  // Cue flags take two rows so close cues don't cover each other's names.
  const [laneWidth, setLaneWidth] = useState(0);
  useEffect(() => {
    const el = waveformContainerRef.current;
    if (!el) return;
    const measure = () => setLaneWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [waveformContainerRef]);
  const flagRows = useMemo(() => {
    const rows = new Map<string, number>();
    const ends = [-Infinity, -Infinity];
    const sorted = [...markers].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
    for (const m of sorted) {
      const pct = timeToViewportPercent(m.timestampSeconds, viewport);
      if (pct === null) continue;
      const x = (pct / 100) * laneWidth;
      const info = compiledByMarkerId.get(m.id);
      const text = info ? `Q${info.cueNumber}: ${m.label}` : `[OFF] ${m.label}`;
      const w = Math.min(150, text.length * 6.6 + 16);
      const row = x >= ends[0] + 2 ? 0 : x >= ends[1] + 2 ? 1 : ends[0] <= ends[1] ? 0 : 1;
      ends[row] = x + w;
      rows.set(m.id, row);
    }
    return rows;
  }, [markers, viewport, laneWidth, compiledByMarkerId]);
  const trackCount = Math.max(1, stems.length);
  const gridStyle = { '--track-count': trackCount, gridTemplateRows: `var(--ruler-h) var(--struct-h) var(--cue-h) repeat(${trackCount}, minmax(var(--track-min), 1fr))` } as CSSProperties;
  const snappedBeatId = draggingMarkerState?.snappedBeat?.id;
  const exportable = markers.filter((m) => m.exportEnabled).length;

  // A track is silent when muted, or when another track is soloed and this one is not.
  const anySolo = stems.some((stem) => stem.solo);
  const silent = (stem: { muted: boolean; solo: boolean }) => stem.muted || (anySolo && !stem.solo);

  return (
    <div className="daw-timeline">
      <div className="daw-body">
        <div className="daw-grid" style={gridStyle}>
          <div className="daw-head daw-head-ruler" style={{ gridRow: 1 }}>
            <span>Bars</span><span>Time</span>
          </div>
          <div className="daw-head daw-head-lane" style={{ gridRow: 2 }}>
            <strong>Structure</strong>
            <span className="daw-head-count">{props.sectionCount || '–'}</span>
          </div>
          <div className="daw-head daw-head-lane" style={{ gridRow: 3 }}>
            <strong>Cues</strong>
            {(props.selectedMarkerIds?.size ?? 0) > 0 ? (
              <span className="cue-selection" role="group" aria-label="Selected cues">
                <span>{props.selectedMarkerIds!.size} selected</span>
                <button type="button" className="cue-selection-btn is-danger" onClick={props.onDeleteSelected} aria-label="Delete selected cues" title="Delete selected cues (Del)"><Trash2 size={14}/></button>
                <button type="button" className="cue-selection-btn" onClick={props.onClearSelection} aria-label="Clear selection" title="Clear selection (Esc)"><X size={14}/></button>
              </span>
            ) : (props.lastDeletedCount ?? 0) > 0 ? (
              <span className="cue-selection" role="status">
                <span>Deleted {props.lastDeletedCount}</span>
                <button type="button" className="cue-selection-btn" onClick={props.onUndoDelete}>Undo</button>
              </span>
            ) : null}
            <span className="daw-head-count" title={`${exportable} exported to grandMA3${props.suggestionCount ? `, ${props.suggestionCount} suggested` : ''}`}>
              {markers.length}{props.suggestionCount ? <em> +{props.suggestionCount}</em> : null}
            </span>
          </div>

          {stems.length === 0 ? (
            <div className="daw-head daw-track-head" style={{ gridRow: 4, ['--track' as string]: MASTER_COLOR.played }}>
              <div className="daw-track-title">
                <AudioLines size={13} aria-hidden="true" />
                <strong title={props.audioFileName}>Mix</strong>
              </div>
              <small className="daw-track-sub" title={props.audioFileName}>{props.audioFileName}</small>
              <label className={`daw-track-add ${props.isAnalyzingStems ? 'is-disabled' : ''}`} title="Add stems: drums, bass, vocals…">
                <Plus size={12} aria-hidden="true" />Stems
                <input type="file" className="visually-hidden" multiple accept="audio/*" onChange={props.handleStemUpload} disabled={props.isAnalyzingStems} />
              </label>
            </div>
          ) : stems.map((stem, idx) => (
            <div key={stem.id} className={`daw-head daw-track-head ${silent(stem) ? 'is-muted' : ''}`}
              style={{ gridRow: 4 + idx, ['--track' as string]: tintFor(stem.stemType).tint }}>
              <div className="daw-track-title">
                <span className="daw-track-dot" aria-hidden="true" />
                <StemName name={stem.name} fileName={stem.fileName} onRename={(name) => props.onRenameStem?.(stem.id, name)} />
              </div>
              <div className="daw-track-controls">
                <span className="daw-track-type" title={stem.fileName}>{stem.stemType}</span>
                <button type="button" className="track-switch" aria-label={`Mute ${stem.name}`} aria-pressed={stem.muted} onClick={() => props.handleToggleStemMute(stem.id)} title="Mute">M</button>
                <button type="button" className="track-switch solo" aria-label={`Solo ${stem.name}`} aria-pressed={stem.solo} onClick={() => props.handleToggleStemSolo(stem.id)} title="Solo">S</button>
              </div>
              <label className="daw-track-volume" title={`Volume ${Math.round(stem.volume * 100)}%`}>
                <Volume2 size={12} aria-hidden="true" />
                <input aria-label={`Volume ${stem.name}`} type="range" min="0" max="1" step="0.01" value={stem.volume}
                  onChange={(e) => props.handleStemVolumeChange(stem.id, Number(e.target.value))} />
              </label>
            </div>
          ))}

          <div className="daw-lane daw-lane-ruler" style={{ gridRow: 1 }}><BarRuler beatGrid={beatGrid} viewport={viewport} /></div>
          <div className="daw-lane daw-lane-struct" style={{ gridRow: 2 }}>
            {props.sectionCount === 0 && <span className="daw-lane-hint">Run Analyze to find intro, verse, chorus…</span>}
          </div>
          <div className="daw-lane daw-lane-cues" style={{ gridRow: 3 }}>
            {markers.length === 0 && props.suggestionCount === 0 && <span className="daw-lane-hint">Press M or “Add cue” to drop a cue at the playhead</span>}
          </div>
          {stems.length === 0 ? (
            <div className="daw-lane daw-lane-track" style={{ gridRow: 4 }}>
              <WaveformLaneCanvas peaks={waveformPeaks} detail={masterDetail} color={MASTER_COLOR.color} playedColor={MASTER_COLOR.played}
                viewport={viewport} songDurationSeconds={config.songDurationSeconds} beatGrid={beatGrid}
                showBeatGridOverlay={showBeatGridOverlay} snappedBeatId={snappedBeatId} />
            </div>
          ) : stems.map((stem, idx) => (
            <div key={stem.id} className={`daw-lane daw-lane-track is-tinted ${silent(stem) ? 'is-muted' : ''}`} style={{ gridRow: 4 + idx, ['--track' as string]: tintFor(stem.stemType).tint }}>
              <WaveformLaneCanvas peaks={stem.waveformPeaks} detail={detailFor(stem)} color={tintFor(stem.stemType).wave} playedColor={tintFor(stem.stemType).played}
                viewport={viewport} songDurationSeconds={config.songDurationSeconds} beatGrid={beatGrid}
                showBeatGridOverlay={showBeatGridOverlay} snappedBeatId={snappedBeatId} />
            </div>
          ))}

          {/* One layer over every lane: scrubbing, sections, cue flags and the playhead share its x scale. */}
          <div
            ref={waveformContainerRef}
            className={`daw-overlay ${handPanning ? 'is-hand-panning' : ''}`}
            style={{ gridRow: '1 / -1' }}
            onMouseDownCapture={(e) => { if (e.button === 1) e.preventDefault(); }}
            onAuxClickCapture={(e) => { if (e.button === 1) e.preventDefault(); }}
            onContextMenu={(e) => {
              // Cue flags open their own menu; anywhere else on the timeline gets this one.
              // Text fields keep the browser's menu (paste); the section menu has its own.
              if ((e.target as HTMLElement).closest('.section-menu, input')) return;
              e.preventDefault();
              const at = pointerTime(e.clientX, e.currentTarget, true);
              const stamp = `${Math.floor(at / 60)}:${(at % 60).toFixed(2).padStart(5, '0')}`;
              setCueMenu({
                x: e.clientX, y: e.clientY, title: `Timeline · ${stamp}`,
                items: [
                  ...(props.onAddCueAt ? [{ label: 'Add cue here', hint: 'M', onSelect: () => props.onAddCueAt!(at) }] : []),
                  ...(props.onPasteAt ? [{ label: props.clipSize ? `Paste ${props.clipSize} cue${props.clipSize === 1 ? '' : 's'} here` : 'Paste here', disabled: !props.clipSize, onSelect: () => props.onPasteAt!(at) }] : []),
                  { label: 'Move playhead here', onSelect: () => seekPlayheadTo(at, false) },
                  { label: 'Fit the whole song', hint: '0', disabled: viewport.zoomFactor <= 1.001,
                    onSelect: () => setViewport({ startSeconds: 0, visibleDurationSeconds: config.songDurationSeconds, zoomFactor: 1 }) },
                ],
              });
            }}
            onPointerDownCapture={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              e.stopPropagation();
              handPan.current = { pointerId: e.pointerId, startX: e.clientX, start: viewport, width: Math.max(1, e.currentTarget.clientWidth) };
              setHandPanning(true);
              props.onHandPan?.(true);
              try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
            }}
            onPointerMoveCapture={(e) => {
              const pan = handPan.current;
              if (!pan || pan.pointerId !== e.pointerId) return;
              e.stopPropagation();
              // Grab the song: dragging right shows what comes before.
              const clientX = e.clientX;
              setViewport((prev) => {
                // Zoomed while holding the button: carry on from the new view.
                if (Math.abs(prev.visibleDurationSeconds - pan.start.visibleDurationSeconds) > 1e-6) {
                  pan.start = prev;
                  pan.startX = clientX;
                  return prev;
                }
                const seconds = -((clientX - pan.startX) / pan.width) * pan.start.visibleDurationSeconds;
                return panViewport(pan.start, seconds, config.songDurationSeconds);
              });
            }}
            onPointerUpCapture={(e) => { if (endHandPan(e.currentTarget, e.pointerId)) e.stopPropagation(); }}
            onPointerCancelCapture={(e) => { if (endHandPan(e.currentTarget, e.pointerId)) e.stopPropagation(); }}
            onLostPointerCaptureCapture={(e) => { if (endHandPan(e.currentTarget, e.pointerId)) e.stopPropagation(); }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const target = e.target as HTMLElement;
              if (target.closest('.marker-pin, button, .count-in-overlay, .section-menu')) return;
              const container = e.currentTarget;
              const cueLane = container.parentElement?.querySelector('.daw-lane-cues')?.getBoundingClientRect();
              const inCueLane = !!cueLane && e.clientY >= cueLane.top && e.clientY <= cueLane.bottom;
              const modifier = e.ctrlKey || e.metaKey || e.shiftKey;
              if (props.onSelectRange && (inCueLane || modifier)) {
                marqueeRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
                  startTime: pointerTime(e.clientX, container, true), add: modifier, moved: false };
                try { container.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
                suppressNextWaveformClickRef.current = true;
                return;
              }
              props.onClearSelection?.();
              container.setPointerCapture(e.pointerId);
              container.classList.add('is-scrubbing');
              suppressNextWaveformClickRef.current = true;
              beginScrub();
              seekPlayheadTo(pointerTime(e.clientX, container, e.altKey));
            }}
            onPointerMove={(e) => {
              const box = marqueeRef.current;
              if (box && box.pointerId === e.pointerId) {
                if (!box.moved && Math.abs(e.clientX - box.startX) < 4 && Math.abs(e.clientY - box.startY) < 4) return;
                box.moved = true;
                const r = e.currentTarget.getBoundingClientRect();
                setMarquee({ left: Math.min(box.startX, e.clientX) - r.left, top: Math.min(box.startY, e.clientY) - r.top,
                  width: Math.abs(e.clientX - box.startX), height: Math.abs(e.clientY - box.startY) });
                props.onSelectRange?.(box.startTime, pointerTime(e.clientX, e.currentTarget, true), box.add);
                return;
              }
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || dragPointerRef.current) return;
              seekPlayheadTo(pointerTime(e.clientX, e.currentTarget, e.altKey));
            }}
            onLostPointerCapture={(e) => {
              const box = marqueeRef.current;
              if (box && box.pointerId === e.pointerId) {
                marqueeRef.current = null;
                setMarquee(null);
                // A click (no drag) in the Cues lane moves the playhead and clears the selection.
                if (!box.moved && !box.add) { props.onClearSelection?.(); seekPlayheadTo(pointerTime(e.clientX, e.currentTarget, e.altKey)); }
                window.setTimeout(() => { suppressNextWaveformClickRef.current = false; }, 0);
                return;
              }
              e.currentTarget.classList.remove('is-scrubbing');
              endScrub();
              window.setTimeout(() => { suppressNextWaveformClickRef.current = false; }, 0);
            }}
            onClick={(e) => {
              if (suppressNextWaveformClickRef.current) { suppressNextWaveformClickRef.current = false; return; }
              seekPlayheadTo(pointerTime(e.clientX, e.currentTarget, e.altKey));
            }}
            title="Click or drag to move the playhead (Alt bypasses snap) · Drag in the Cues lane, or Ctrl/Shift + drag, to select cues · Ctrl or Alt + wheel to zoom · Shift + wheel or middle-button drag to scroll"
          >
            {trim && <div className="trim-overlay">
              <div className="trim-shade" style={{right: (100-percent(trim.start))+'%'}} />
              <div className="trim-shade" style={{left: percent(trim.end)+'%'}} />
              {(['start','end'] as const).map(edge => {
                const pos = percent(trim[edge]);
                if (pos < -0.001 || pos > 100.001) return null;
                const first = edge === 'start';
                return <button key={edge} type="button" role="slider" className={'trim-handle trim-'+edge}
                  aria-label={'Trim '+edge} aria-valuenow={trim[edge]} aria-valuetext={formatTime(trim[edge])}
                  aria-valuemin={first ? 0 : trim.start+1} aria-valuemax={first ? trim.end-1 : config.songDurationSeconds}
                  title={'Drag to set '+edge+' (Alt bypasses snap)'} style={{left:pos+'%'}}
                  onClick={e=>e.stopPropagation()} onLostPointerCapture={e=>e.stopPropagation()}
                  onPointerDown={e=>{
                    if (e.button !== 0) return;
                    const el = e.currentTarget;
                    const rect = el.getBoundingClientRect();
                    el.dataset.offset = String(e.clientX - (first ? rect.left : rect.right));
                    el.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={e=>{
                    const el = e.currentTarget;
                    const lane = waveformContainerRef.current;
                    if (lane && el.hasPointerCapture(e.pointerId))
                      trim.move(edge,pointerTime(e.clientX-Number(el.dataset.offset),lane,e.altKey));
                  }}
                  onKeyDown={e=>{
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                    e.stopPropagation();
                    e.preventDefault();
                    trim.move(edge,trim[edge]+(e.shiftKey ? 0.1 : 0.01)*(e.key==='ArrowLeft' ? -1 : 1));
                  }}>
                  <span>{first ? 'IN' : 'OUT'}</span>
                </button>;
              })}
            </div>}
            {suggestionLayer}

            {markers.map((m) => {
              const isThisDragging = draggingMarkerState?.markerId === m.id;
              const rawLeftPct = timeToViewportPercent(m.timestampSeconds, viewport);
              if (rawLeftPct === null && !isThisDragging) return null;
              const leftPct =
                rawLeftPct !== null
                  ? rawLeftPct
                  : m.timestampSeconds <= viewport.startSeconds
                  ? 0
                  : 100;

              const compiledInfo = compiledByMarkerId.get(m.id);
              const color = props.cueColor ? props.cueColor(m) : CATEGORY_COLORS[m.category];
              const snappedBeat = isThisDragging ? draggingMarkerState?.snappedBeat : null;

              return (
                <div
                  key={m.id}
                  className={`marker-pin ${isThisDragging ? 'is-dragging' : ''} ${focusedMarkerId === m.id ? 'is-focused' : ''} ${props.selectedMarkerIds?.has(m.id) ? 'is-selected' : ''}`}
                  style={{
                    left: `${leftPct}%`,
                    ['--cue' as string]: m.exportEnabled ? color : '#64748b',
                    ['--flag-row' as string]: flagRows.get(m.id) ?? 0,
                    opacity: m.exportEnabled ? 1 : 0.45,
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    suppressNextWaveformClickRef.current = false;
                  }}
                  title={
                    compiledInfo
                      ? `Cue ${compiledInfo.cueNumber}: ${m.label} (${compiledInfo.absoluteSmpte}) — Drag flag or use Left/Right Arrow keys to reposition`
                      : `${m.label} (Export Disabled)`
                  }
                >
                  <div
                    tabIndex={0}
                    className={`marker-pin-flag drag-handle ${isThisDragging ? 'dragging' : ''}`}
                    aria-label={`${
                      compiledInfo ? `Cue ${compiledInfo.cueNumber}: ` : ''
                    }${m.label} at ${m.timestampSeconds.toFixed(
                      3
                    )} seconds. Drag handle or use Left and Right arrow keys to move marker. Double-click or press F2 to rename. Right-click or the Menu key for more.`}
                    style={{
                      backgroundColor: m.exportEnabled ? color : '#64748b',
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      suppressNextWaveformClickRef.current = false;
                      const group = groupDragRef.current;
                      groupDragRef.current = null;
                      if (group?.moved) return; // the end of a drag, not a click
                      if (props.onSelectCue) props.onSelectCue(m.id, clickMode(ev));
                      else if ((ev.shiftKey || ev.ctrlKey || ev.metaKey) && props.onToggleSelect) props.onToggleSelect(m.id);
                      else onSelectMarker?.(m.id);
                    }}
                    onPointerDown={(ev) => {
                      if (ev.button !== 0) return;
                      ev.stopPropagation();
                      const pinEl = ev.currentTarget.parentElement;
                      const pinRect = pinEl
                        ? pinEl.getBoundingClientRect()
                        : ev.currentTarget.getBoundingClientRect();
                      const offsetX = ev.clientX - pinRect.left;
                      dragPointerRef.current = {
                        markerId: m.id,
                        pointerId: ev.pointerId,
                        offsetX,
                        startClientX: ev.clientX,
                        hasExceededThreshold: false,
                      };
                      const selection = props.selectedMarkerIds;
                      const origin = new Map<string, number>();
                      if (selection?.has(m.id) && selection.size > 1) {
                        for (const other of markers) if (selection.has(other.id)) origin.set(other.id, other.timestampSeconds);
                      }
                      groupDragRef.current = { markerId: m.id, origin, modifier: ev.ctrlKey || ev.metaKey || ev.shiftKey, moved: false, gesture: `drag-${m.id}-${Date.now()}` };
                      try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* pointer already gone */ }
                    }}
                    onPointerMove={(ev) => {
                      const drag = dragPointerRef.current;
                      if (
                        !drag ||
                        drag.markerId !== m.id ||
                        !ev.currentTarget.hasPointerCapture(ev.pointerId)
                      ) {
                        return;
                      }
                      if (
                        !drag.hasExceededThreshold &&
                        Math.abs(ev.clientX - drag.startClientX) < 4
                      ) {
                        return;
                      }
                      drag.hasExceededThreshold = true;
                      suppressNextWaveformClickRef.current = true;

                      const container = waveformContainerRef.current;
                      if (!container) return;
                      const rect = container.getBoundingClientRect();
                      const ratio =
                        (ev.clientX - drag.offsetX - rect.left) / Math.max(1, rect.width);
                      const candidateTime = viewportRatioToTime(
                        ratio,
                        viewport,
                        config.songDurationSeconds
                      );
                      const effectiveSnap = snapMode !== 'off' && !ev.altKey;
                      const maxSnapDist = snapMode === 'bar'
                        ? viewport.visibleDurationSeconds * 0.05
                        : Math.min(0.18, viewport.visibleDurationSeconds * 0.025);
                      const visibleEnd =
                        viewport.startSeconds + viewport.visibleDurationSeconds;
                      const visibleBeatGrid = beatGrid.filter(
                        (gp) =>
                          (snapMode !== 'bar' || gp.beat === 1) &&
                          gp.timestampSeconds >= viewport.startSeconds - 1e-4 &&
                          gp.timestampSeconds <= visibleEnd + 1e-4
                      );
                      const snapped = snapTimeToBeatGrid(
                        candidateTime,
                        visibleBeatGrid,
                        effectiveSnap,
                        config.songDurationSeconds,
                        maxSnapDist
                      );
                      setDraggingMarkerState({
                        markerId: m.id,
                        snappedBeat: snapped.snappedBeat,
                      });
                      const group = groupDragRef.current;
                      if (group?.markerId === m.id) group.moved = true;
                      const from = group?.origin.get(m.id);
                      if (group && from !== undefined && group.origin.size > 1 && props.onMoveMarkers) {
                        // Move every selected cue by the same amount, stopping at the song's edges.
                        const times = [...group.origin.values()];
                        const delta = Math.max(-Math.min(...times), Math.min(config.songDurationSeconds - Math.max(...times), snapped.timestampSeconds - from));
                        props.onMoveMarkers([...group.origin].map(([id, t]) => ({ id, timestampSeconds: Number((t + delta).toFixed(3)) })), group.gesture);
                      } else if (group && props.onMoveMarkers) {
                        props.onMoveMarkers([{ id: m.id, timestampSeconds: snapped.timestampSeconds }], group.gesture);
                      } else {
                        updateMarker(m.id, { timestampSeconds: snapped.timestampSeconds });
                      }
                    }}
                    onLostPointerCapture={() => {
                      const drag = dragPointerRef.current;
                      if (drag && drag.markerId === m.id && !drag.hasExceededThreshold && !groupDragRef.current?.modifier) {
                        seekPlayheadTo(m.timestampSeconds);
                      }
                      if (drag?.markerId === m.id) {
                        dragPointerRef.current = null;
                      }
                      setDraggingMarkerState((prev) =>
                        prev?.markerId === m.id ? null : prev
                      );
                      window.setTimeout(() => {
                        suppressNextWaveformClickRef.current = false;
                      }, 0);
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      setRenamingId(m.id);
                    }}
                    onContextMenu={(ev) => {
                      ev.stopPropagation();
                      if ((ev.target as HTMLElement).closest('input')) return; // the rename field keeps paste
                      ev.preventDefault();
                      openCueMenu(m, ev.clientX, ev.clientY, compiledInfo?.cueNumber);
                    }}
                    onKeyDown={(ev) => {
                      if (renamingId === m.id) return;
                      if (ev.key === 'F2' || ev.key === 'Enter') {
                        ev.preventDefault();
                        ev.stopPropagation();
                        setRenamingId(m.id);
                        return;
                      }
                      if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        const box = ev.currentTarget.getBoundingClientRect();
                        openCueMenu(m, box.left, box.bottom + 2, compiledInfo?.cueNumber);
                        return;
                      }
                      // Alt + arrows move the whole selection by a beat: App handles that.
                      if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && !ev.altKey) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        const step = ev.shiftKey ? 0.25 : 0.05;
                        const delta = ev.key === 'ArrowLeft' ? -step : step;
                        const nextTime = nudgeMarkerTimestamp(
                          m.timestampSeconds,
                          delta,
                          config.songDurationSeconds
                        );
                        updateMarker(m.id, { timestampSeconds: nextTime });
                        setViewport((prev) =>
                          ensureTimeVisibleInViewport(
                            prev,
                            nextTime,
                            config.songDurationSeconds
                          )
                        );
                      }
                    }}
                  >
                    {renamingId === m.id ? (
                      <>
                        {compiledInfo ? `Q${compiledInfo.cueNumber}: ` : '[OFF] '}
                        <input className="marker-pin-rename" aria-label={`New name for ${m.label}`} defaultValue={m.label} autoFocus
                          placeholder={m.analysisLabel}
                          onFocus={(ev) => ev.currentTarget.select()}
                          onPointerDown={(ev) => ev.stopPropagation()}
                          onPointerMove={(ev) => ev.stopPropagation()}
                          onPointerUp={(ev) => ev.stopPropagation()}
                          onClick={(ev) => ev.stopPropagation()}
                          onDoubleClick={(ev) => ev.stopPropagation()}
                          onBlur={(ev) => commitRename(m, ev.currentTarget.value)}
                          onKeyDown={(ev) => {
                            ev.stopPropagation();
                            if (ev.key === 'Enter') { ev.preventDefault(); ev.currentTarget.blur(); }
                            else if (ev.key === 'Escape') {
                              ev.preventDefault();
                              // Put the old name back first: moving focus away commits what the field holds.
                              ev.currentTarget.value = m.label;
                              ev.currentTarget.closest<HTMLElement>('.marker-pin-flag')?.focus();
                              setRenamingId(null);
                            }
                          }} />
                      </>
                    ) : compiledInfo ? `Q${compiledInfo.cueNumber}: ${m.label}` : `[OFF] ${m.label}`}
                  </div>

                  {isThisDragging && (
                    <div className="marker-drag-tooltip mono">
                      {m.timestampSeconds.toFixed(3)}s
                      {compiledInfo ? ` (${compiledInfo.absoluteSmpte})` : ''}
                      {snappedBeat ? ` • Snapped Bar ${snappedBeat.bar}.${snappedBeat.beat}` : ''}
                    </div>
                  )}
                </div>
              );
            })}

            <PlayheadCursor viewport={viewport} />

            {/* Visual Pre-Roll / Count-In Metronome Overlay */}
            {countInState?.active && (() => {
              const beatInfo = getCountInBeatInfo(
                countInState.currentBeatIndex,
                countInMode,
                timeSignature.beats
              );
              return (
                <div className="count-in-overlay" aria-live="assertive">
                  <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--accent-ma3)', letterSpacing: '0.06em' }}>
                    COUNT-IN: BAR {beatInfo.barNumber} OF {beatInfo.totalBars}
                  </div>
                  <div className="count-in-number">{beatInfo.beatInBar}</div>
                  <div className="count-in-subtext">
                    Audio playback begins in {beatInfo.remainingBeats} beat{beatInfo.remainingBeats === 1 ? '' : 's'}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    style={{ marginTop: '0.5rem', pointerEvents: 'auto' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      cancelCountIn();
                    }}
                  >
                    Cancel Count-In
                  </button>
                </div>
              );
            })()}
            {marquee && <div className="daw-marquee" aria-hidden="true" style={marquee} />}
          </div>
        </div>
      </div>
      <TimelineScrollbar viewport={viewport} songDurationSeconds={config.songDurationSeconds} setViewport={setViewport} />
      {cueMenu && <ContextMenu menu={cueMenu} onClose={() => setCueMenu(null)} />}
    </div>
  );
}

/** A track name; double-click (or Enter when focused) to rename it inline. */
function StemName({ name, fileName, onRename }: { name: string; fileName?: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  if (editing) {
    const commit = () => { const v = value.trim(); if (v && v !== name) onRename(v.slice(0, 40)); setEditing(false); };
    return (
      <input className="daw-track-rename" aria-label={`New name for ${name}`} value={value} autoFocus maxLength={40}
        onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') setEditing(false); e.stopPropagation(); }} />
    );
  }
  return (
    <strong tabIndex={0} title={`${fileName ? fileName + ' · ' : ''}Double-click to rename`} aria-label={`${name}. Press Enter to rename`}
      onDoubleClick={() => { setValue(name); setEditing(true); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); setValue(name); setEditing(true); } }}>
      {name}
    </strong>
  );
}
