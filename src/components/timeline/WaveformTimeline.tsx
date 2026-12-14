import type { MutableRefObject, Dispatch, ReactNode, SetStateAction } from 'react';
import { BeatGridPoint, ExportConfiguration, Marker } from '../../types/cueforge';
import { CountInMode, getCountInBeatInfo } from '../../core/countIn';
import { AudioStem } from '../../core/stemManager';
import { TimeSignature } from '../../core/metronome';
import { TimelineViewport, ensureTimeVisibleInViewport, nudgeMarkerTimestamp, snapTimeToBeatGrid, timeToViewportPercent, viewportRatioToTime } from '../../core/timelineNavigation';
import { CATEGORY_COLORS } from '../categoryColors';
import { MultitrackLaneCanvas } from '../waveform/MultitrackLaneCanvas';
import { WaveformLaneCanvas } from '../waveform/WaveformLaneCanvas';
import { PlayheadCursor } from '../playback/PlayheadCursor';
import { WaveformDetail } from '../../core/waveformDetail';

export interface WaveformTimelineProps {
  /** Opens the cue's name for editing (double-click or F2 on its flag). */
  onRenameMarker?: (markerId: string) => void;
  /** Shows the cue in the inspector (click on its flag). */
  onSelectMarker?: (markerId: string) => void;
  beatGrid: BeatGridPoint[];
  cancelCountIn: () => void;
  beginScrub: () => void;
  endScrub: () => void;
  masterDetail?: WaveformDetail;
  waveformPeaks: number[];
  compiledByMarkerId: Map<string, { cueNumber: number; eventIndex: number; token: string; relativeTime: string; absoluteSmpte: string; ma3Time: string; totalFrames: number; }>;
  config: ExportConfiguration;
  countInMode: CountInMode;
  countInState: { active: boolean; currentBeatIndex: number; } | null;
  draggingMarkerState: { markerId: string; snappedBeat: BeatGridPoint | null; } | null;
  dragPointerRef: MutableRefObject<{ markerId: string; pointerId: number; offsetX: number; startClientX: number; hasExceededThreshold: boolean; } | null>;
  markers: Marker[];
  multitrackView: boolean;
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  setDraggingMarkerState: Dispatch<SetStateAction<{ markerId: string; snappedBeat: BeatGridPoint | null; } | null>>;
  setViewport: Dispatch<SetStateAction<TimelineViewport>>;
  showBeatGridOverlay: boolean;
  snapToBeatGrid: boolean;
  stems: AudioStem[];
  suppressNextWaveformClickRef: MutableRefObject<boolean>;
  timeSignature: TimeSignature;
  updateMarker: (id: string, patch: Partial<Marker>) => void;
  viewport: TimelineViewport;
  waveformContainerRef: MutableRefObject<HTMLDivElement | null>;
  /** Analysis sections and suggested cues drawn over the waveform. */
  suggestionLayer?: ReactNode;
}

export function WaveformTimeline({ beatGrid, beginScrub, cancelCountIn, compiledByMarkerId, config, countInMode, countInState, draggingMarkerState, dragPointerRef, endScrub, markers, masterDetail, multitrackView, seekPlayheadTo, setDraggingMarkerState, setViewport, showBeatGridOverlay, snapToBeatGrid, stems, suppressNextWaveformClickRef, timeSignature, updateMarker, viewport, waveformContainerRef, waveformPeaks, suggestionLayer, onRenameMarker, onSelectMarker }: WaveformTimelineProps) {
  const pointerTime = (clientX: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    return viewportRatioToTime(ratio, viewport, config.songDurationSeconds);
  };
  return (
    <>
    {/* Waveform Canvas with Interactive Confirmed Marker Flags */}
    <div
      ref={waveformContainerRef}
      className={`waveform-container ${stems.length > 0 && multitrackView ? 'multitrack-mode' : ''}`}
      style={
        stems.length > 0 && multitrackView
          ? { height: `${Math.max(148, stems.length * 64)}px` }
          : undefined
      }
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        if (target.closest('.marker-pin, button, .count-in-overlay')) return;
        const container = e.currentTarget;
        container.setPointerCapture(e.pointerId);
        container.classList.add('is-scrubbing');
        suppressNextWaveformClickRef.current = true;
        beginScrub();
        seekPlayheadTo(pointerTime(e.clientX, container));
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId) || dragPointerRef.current) return;
        seekPlayheadTo(pointerTime(e.clientX, e.currentTarget));
      }}
      onLostPointerCapture={(e) => {
        e.currentTarget.classList.remove('is-scrubbing');
        endScrub();
        window.setTimeout(() => {
          suppressNextWaveformClickRef.current = false;
        }, 0);
      }}
      onClick={(e) => {
        if (suppressNextWaveformClickRef.current) {
          suppressNextWaveformClickRef.current = false;
          return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
        const targetTime = viewportRatioToTime(
          ratio,
          viewport,
          config.songDurationSeconds
        );
        seekPlayheadTo(targetTime);
      }}
      title="Click anywhere on the waveform or stem lanes to scrub playhead (Ctrl/Alt+Wheel to zoom, Shift+Wheel to pan)"
    >
      {stems.length > 0 && multitrackView ? (
        <div className="multitrack-lanes-wrapper">
          {stems.map((stem, idx) => (
            <div
              key={stem.id}
              className="multitrack-lane"
              style={{
                height: '64px',
                borderBottom: idx < stems.length - 1 ? '1px solid rgba(255, 255, 255, 0.08)' : 'none',
                opacity: stem.muted ? 0.35 : 1,
              }}
            >
              <div className="multitrack-lane-badge" style={{ borderColor: `${stem.color}55` }}>
                <span className="multitrack-dot" style={{ backgroundColor: stem.color }} />
                <span className="multitrack-name">{stem.name}</span>
                <span className="multitrack-type" style={{ color: stem.color }}>{stem.stemType}</span>
                {stem.muted && <span className="multitrack-flag-m" title="Muted">M</span>}
                {stem.solo && <span className="multitrack-flag-s" title="Solo">S</span>}
              </div>
              <MultitrackLaneCanvas
                stem={stem}
                viewport={viewport}
                songDurationSeconds={config.songDurationSeconds}
                beatGrid={beatGrid}
                showBeatGridOverlay={showBeatGridOverlay}
                snappedBeatId={draggingMarkerState?.snappedBeat?.id}
                isLast={idx === stems.length - 1}
              />
            </div>
          ))}
        </div>
      ) : (
        <WaveformLaneCanvas
          className="waveform-canvas"
          peaks={waveformPeaks}
          detail={masterDetail}
          color="#6b6f78"
          playedColor="#d4d6dc"
          viewport={viewport}
          songDurationSeconds={config.songDurationSeconds}
          beatGrid={beatGrid}
          showBeatGridOverlay={showBeatGridOverlay}
          snappedBeatId={draggingMarkerState?.snappedBeat?.id}
          showTimeRuler
        />
      )}

      {suggestionLayer}

      {/* Confirmed Markers Overlay — Rendered in stable ID order to preserve pointer capture during drag */}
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
        const color = CATEGORY_COLORS[m.category];
        const snappedBeat = isThisDragging ? draggingMarkerState?.snappedBeat : null;

        return (
          <div
            key={m.id}
            className={`marker-pin ${isThisDragging ? 'is-dragging' : ''}`}
            style={{
              left: `${leftPct}%`,
              backgroundColor: m.exportEnabled ? color : '#475569',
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
              )} seconds. Drag handle or use Left and Right arrow keys to move marker. Double-click or press F2 to rename.`}
              style={{
                backgroundColor: m.exportEnabled ? color : '#64748b',
              }}
              onClick={(ev) => {
                ev.stopPropagation();
                suppressNextWaveformClickRef.current = false;
                onSelectMarker?.(m.id);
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
                ev.currentTarget.setPointerCapture(ev.pointerId);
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
                const effectiveSnap = snapToBeatGrid && !ev.altKey;
                const maxSnapDist = Math.min(
                  0.18,
                  viewport.visibleDurationSeconds * 0.025
                );
                const visibleEnd =
                  viewport.startSeconds + viewport.visibleDurationSeconds;
                const visibleBeatGrid = beatGrid.filter(
                  (gp) =>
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
                updateMarker(m.id, { timestampSeconds: snapped.timestampSeconds });
              }}
              onLostPointerCapture={() => {
                const drag = dragPointerRef.current;
                if (drag && drag.markerId === m.id && !drag.hasExceededThreshold) {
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
                onRenameMarker?.(m.id);
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'F2' || ev.key === 'Enter') {
                  ev.preventDefault();
                  ev.stopPropagation();
                  onRenameMarker?.(m.id);
                  return;
                }
                if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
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
              {compiledInfo ? `Q${compiledInfo.cueNumber}: ${m.label}` : `[OFF] ${m.label}`}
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

      {/* Playhead Line */}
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
            <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#f59e0b', letterSpacing: '0.06em' }}>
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
    </div>
    </>
  );
}
