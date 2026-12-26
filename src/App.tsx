import { TrimPanel, useTrimRange } from './components/tabs/TrimPanel';
import { instrumentalSections } from './core/ml/detail';
import { cueHistory, editCues, stepCues, isSectionCue, sectionsFromCues } from './core/cueHistory';
import { copyCues, pasteCues, type CueClip } from './core/cueClipboard';
import { selectionAfterClick, selectionInRange } from './core/cueSelection';
import { detailFromBuffer, WaveformDetail } from './core/waveformDetail';
import { clearFeedback, type Verdict } from './core/ml/feedback';
import { sliceAudioBuffer, trimBeatGrid, trimCandidates, trimMarkers, trimSections, wavFromChannels, type TrimRange } from './core/audioTrim';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CueTrigger,
  BeatGridPoint,
  ExportConfiguration,
  Marker,
  MarkerCategory,
} from './types/cueforge';
import { analyzeStructure, AnalysisMode } from './core/structureAnalysis';
import { removeReviewedCandidates } from './core/stemAnalysis';
import { ProjectSnapshot, ProjectSummary, packStem, unpackStem, saveLibraryProject, readLibraryProject, listLibraryProjects, exportProjectArchive, importProjectArchive, deleteLibraryProject, renameLibraryProject, duplicateLibraryProject } from './core/projectLibrary';
import { compileShow } from './core/compiler';
import { validateCompiledShow } from './core/validator';
import { generateMa3ExportBundle } from './core/ma3Exporter';
import { generateEnhancedMa3ExportBundle } from './core/ma3AppearanceAndMarkers';
import { buildGrandMa3UsbZip } from './core/zipExporter';
import { sectionAt, sectionColor } from './core/sectionColors';
import type { ParsedChart } from './core/chart/chartParser';
import { alignToSequence, chartSequence } from './core/chart/chartAlignment';
import { readChartPdf } from './core/chart/readChartPdf';
import { defaultStemName } from './core/stemManager';
import { CATEGORY_COLORS } from './components/categoryColors';
import { generateLtcAudioWav } from './core/ltcGenerator';
import { TapTempoTracker } from './core/tapTempo';
import {
  bulkDeleteMarkers,
  bulkNudgeTime,
  bulkUpdateCategory,
  bulkUpdateDelay,
  bulkUpdateExportEnabled,
  bulkUpdateFadeIn,
  selectMarkersByCategory,
} from './core/bulkOperations';
import {
  CountInMode,
  getCountInBeatInfo,
  getCountInTotalBeats,
} from './core/countIn';
import { importMarkersFromFileContent } from './core/dawImporter';
import {
  AudioStem,
  extractWaveformPeaks,
  inferStemType,
  STEM_COLORS,
  StemType,
} from './core/stemManager';
import {
  promoteCandidateToMarker,
  TransientCandidate,
  isAcceptedSuggestion,
} from './core/multiBandAnalysis';
import {
  getSecondsPerBeat,
  MetronomeEngine,
  TimeSignature,
} from './core/metronome';
import {
  CueForgeProjectData,
  deserializeProjectFromJson,
  clearProjectFromLocalStorage,
  loadProjectFromLocalStorage,
  saveProjectToLocalStorage,
} from './core/projectPersistence';
import {
  formatSecondsToSmpte,
} from './core/timecodeMath';
import {
  analyzeAudioBuffer,
  createDefaultDemoShow,
  generateBeatGrid,
} from './core/audioAnalysis';
import {
  AnalysisSuperseded,
  analyzeSongWithModels,
  cancelSongAnalysis,
  describeStatus,
  mixStems,
  modelFailureMessage,
  refineWithStems,
  SongAnalysis,
  StemInput,
  toBeatGridPoints,
  toStructureCandidates,
  withSensitivity,
} from './core/ml/musicAnalysisClient';
import { AnalysisProgressOverlay, AnalysisRunState } from './components/analysis/AnalysisProgressOverlay';
import { sectionKey, SuggestionLayer, TimelineSection } from './components/timeline/SuggestionLayer';
import {
  TimelineViewport,
  clampMarkerTime,
  computeZoomedViewport,
  zoomViewportAround,
  wheelZoomMultiplier,
  ensureTimeVisibleInViewport,
  followPlayheadViewport,
  panViewport,
  shouldIgnoreGlobalShortcut,
  isTextEntryTarget,
  snapTimeToBeatGrid,
  viewportRatioToTime,
} from './core/timelineNavigation';
import { ShowSettingsPanel } from './components/settings/ShowSettingsPanel';
import { TimecodeOutPanel } from './components/playback/TimecodeOutPanel';
import { useTimecodeOutput } from './components/playback/useTimecodeOutput';
import { ExportTab } from './components/tabs/ExportTab';
import { AnalysisTab } from './components/tabs/AnalysisTab';
import { MixerTab } from './components/tabs/MixerTab';
import { MarkersTab } from './components/tabs/MarkersTab';

import type { ActiveTab } from './components/activeTab';
import { PlaybackEngine } from './core/playback/PlaybackEngine';
import { createPlayheadStore } from './core/playback/playheadStore';
import { stemGains, displayLeadSeconds, VISUAL_SYNC_KEY } from './core/playback/audioClock';
import { buildCompositeSliced, CompositeCancelled } from './core/playback/compositeBuilder';
import { PlayheadContext } from './components/playback/PlayheadContext';
import { StepBar, StepViewTabs, type StepSummary } from './components/layout/StepBar';
import type { WorkflowStepId } from './components/layout/workflowSteps';
import { TempoBar } from './components/timeline/TempoBar';
import { AppHeader } from './components/layout/AppHeader';
import { PanelSplitter, useTimelineHeight } from './components/layout/PanelSplitter';
import { ShortcutsPanel } from './components/layout/ShortcutsPanel';
import { DawTimeline } from './components/timeline/DawTimeline';
import { DawToolbar, type SnapMode } from './components/timeline/DawToolbar';
import { ProjectHome, type NewProjectRequest } from './components/projects/ProjectHome';
import { ProjectMenu } from './components/projects/ProjectMenu';
import { runAgentTool, type AgentHost } from './core/agent/agentTools';
import { startAgentBridge } from './core/agent/agentBridge';
import { LOCAL_ANALYSIS_URL, localServerEnabled } from './core/ml/localAnalysisServer';

export function App() {
  const [masterDetail, setMasterDetail] = useState<WaveformDetail>();
  const defaultDemo = useMemo(() => createDefaultDemoShow(), []);

  // Try restoring saved session from localStorage on initial boot
  const initialSavedProject = useMemo(() => loadProjectFromLocalStorage(), []);

  const [projectId, setProjectId] = useState<string>(() => crypto.randomUUID());
  const [projectReady, setProjectReady] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  /** A project is loaded in the editor (false after deleting the open one, or before the first). */
  const [editorOpen, setEditorOpen] = useState(false);
  /** The project list (start screen) is showing. */
  const [showHome, setShowHome] = useState(false);
  /** Open the start screen with the New project form already showing. */
  const [createOnHome, setCreateOnHome] = useState(false);
  const [timelineHeight, setTimelineHeight] = useTimelineHeight();
  const [projectList, setProjectList] = useState<ProjectSummary[]>([]);
  const [projectStatus, setProjectStatus] = useState('Opening project…');
  const [projectError, setProjectError] = useState('');
  const playbackBlob = useRef<Blob>();
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const latestProject = useRef<ProjectSnapshot>();
  const projectEpoch = useRef(0);

  useEffect(() => { clearFeedback(); }, []);
  const [history, setHistory] = useState(() => cueHistory(initialSavedProject?.markers ?? defaultDemo.markers));
  const markers = history.current;
  const setMarkers = useCallback((update: React.SetStateAction<Marker[]>, gesture?: string) => {
    setHistory(h => editCues(h, update, gesture));
  }, []);
  const [beatGrid, setBeatGrid] = useState<BeatGridPoint[]>(
    () => initialSavedProject?.beatGrid ?? defaultDemo.beatGrid
  );
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>(
    () => initialSavedProject?.waveformPeaks ?? defaultDemo.waveformPeaks
  );
  const [bpm, setBpm] = useState<number>(
    () => initialSavedProject?.bpm ?? defaultDemo.bpm
  );
  // Time Signature & Metronome
  const [timeSignature, setTimeSignature] = useState<TimeSignature>(
    () => initialSavedProject?.timeSignature ?? { beats: 4, unit: 4 }
  );
  const [metronomeEnabled, setMetronomeEnabled] = useState<boolean>(false);
  const [metronomeVolume, setMetronomeVolume] = useState<number>(0.7);
  const metronomeRef = useRef<MetronomeEngine>(new MetronomeEngine());


  const [showBeatGridOverlay, setShowBeatGridOverlay] = useState<boolean>(true);
  const [snapMode, setSnapMode] = useState<SnapMode>('beat');
  const [activeTab, setActiveTab] = useState<ActiveTab>('markers');
  const [showMarkerDetails, setShowMarkerDetails] = useState(false);
  const [focusedMarkerId, setFocusedMarkerId] = useState<string | null>(null);
  // Cues copied with Ctrl+C or Ctrl+X, pasted at the playhead with Ctrl+V.
  const cueClipRef = useRef<CueClip | null>(null);
  const [clipSize, setClipSize] = useState(0);
  const focusedMarkerIdRef = useRef<string | null>(null);
  focusedMarkerIdRef.current = focusedMarkerId;
  const [trimOpen, setTrimOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Multi-band analysis transient candidate review shelf
  const [stagedCandidates, setStagedCandidates] = useState<TransientCandidate[]>([]);
  const [isAnalyzingStems, setIsAnalyzingStems] = useState(false);
  const [analysisMessage, setAnalysisMessage] = useState('');
  const reviewedCandidateIds = useRef(new Set<string>());
  const analysisMode: AnalysisMode = 'structure';
  const [analysisSensitivity, setAnalysisSensitivity] = useState<number>(0.5);
  // Latest beat/structure model result for the loaded song (not for stems).
  const songAnalysisRef = useRef<SongAnalysis | null>(null);
  /** The analysis as last shown (tuned and stem-refined), so renaming a section can relabel its suggestions. */
  const appliedAnalysisRef = useRef<SongAnalysis | null>(null);
  /** Section names the user picked by hand, keyed by section start in ms. They survive re-analysis. */
  const sectionNamesRef = useRef(new Map<number, string>());
  /** Optional chord chart for the song: names sections and merges phrases; the audio still sets the times. */
  const [songChart, setSongChart] = useState<ParsedChart | null>(null);
  const songChartRef = useRef<ParsedChart | null>(null);
  // What the cached analysis was computed from: the uploaded song, or a set of stem ids.
  const songAnalysisSourceRef = useRef<string>('');
  const modelRunRef = useRef(0);
  // Blocking progress panel while stems import and the models run; null when idle.
  const [analysisRun, setAnalysisRun] = useState<AnalysisRunState | null>(null);
  const [songSections, setSongSections] = useState<TimelineSection[]>([]);

  // Multi-Stem Audio Workspace
  const [stems, setStems] = useState<AudioStem[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);

  // grandMA3 Appearance & MarkerTrack options
  const [includeCueAppearances, setIncludeCueAppearances] = useState<boolean>(true);
  const [baseAppearancePoolId, setBaseAppearancePoolId] = useState<number>(101);
  const [includeMarkerTrack, setIncludeMarkerTrack] = useState<boolean>(true);
  // Off: the export builds only the Sequence and leaves the Timecode pool alone.
  const [includeTimecode, setIncludeTimecode] = useState<boolean>(true);

  const [config, setConfig] = useState<ExportConfiguration>(() => ({
    songTitle: initialSavedProject?.config?.songTitle ?? 'Solaris_MainShow',
    ma3Version: '2.5.x',
    sequenceId: initialSavedProject?.config?.sequenceId ?? 101,
    sequenceName: initialSavedProject?.config?.sequenceName ?? 'Solaris_Seq',
    timecodeId: initialSavedProject?.config?.timecodeId ?? 101,
    timecodeName: initialSavedProject?.config?.timecodeName ?? 'Solaris_TC',
    macroId: initialSavedProject?.config?.macroId ?? 101,
    timecodeSlot: initialSavedProject?.config?.timecodeSlot ?? 1,
    frameRate: initialSavedProject?.config?.frameRate ?? 30,
    timecodeOffsetSeconds: initialSavedProject?.config?.timecodeOffsetSeconds ?? 3600, // 01:00:00:00
    latencyCompensationMs: initialSavedProject?.config?.latencyCompensationMs ?? 0,
    globalEventFadeOverrideSeconds: initialSavedProject?.config?.globalEventFadeOverrideSeconds,
    executionMode: initialSavedProject?.config?.executionMode ?? 'Goto(Status)',
    allowOverwriteExistingObjects: initialSavedProject?.config?.allowOverwriteExistingObjects ?? false,
    ma3DataPoolName: initialSavedProject?.config?.ma3DataPoolName ?? 'Default',
    uppercaseCueNames: initialSavedProject?.config?.uppercaseCueNames ?? false,
    songDurationSeconds: initialSavedProject?.config?.songDurationSeconds ?? defaultDemo.durationSeconds,
  }));

  // Timeline zoom & pan viewport state
  const [viewport, setViewport] = useState<TimelineViewport>(() =>
    computeZoomedViewport(defaultDemo.durationSeconds, 1, 0)
  );

  // SMPTE offset text input state synced with config.timecodeOffsetSeconds
  const [smpteOffsetInput, setSmpteOffsetInput] = useState<string>('01:00:00:00');

  // Audio playback / playhead transport. The live position lives in playheadStore (outside
  // React state) and the audio runs in PlaybackEngine on the AudioContext clock.
  const playheadStore = useMemo(() => createPlayheadStore(0), []);
  const stopPreview = useRef<(() => void) | null>(null);
  const engine = useMemo(() => new PlaybackEngine(metronomeRef.current), []);
  useEffect(() => () => engine.dispose(), [engine]);
  const [masterBuffer, setMasterBuffer] = useState<AudioBuffer | null>(null);
  // Whatever was loaded last is what plays: a newly added full mix wins over older stems.
  const [playStems, setPlayStems] = useState(false);
  const currentPlayhead = useCallback(
    () => (engine.isPlaying ? engine.position() : playheadStore.get()),
    [engine, playheadStore]
  );

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;
  const [audioFileName, setAudioFileName] = useState<string>('Solaris — Demo Track (Built-in)');
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  // A page turn gliding during playback. Zooming or scrolling by hand cancels it.
  const followAnimationRef = useRef<{ from: number; to: number; startMs: number } | null>(null);
  const spaceTookOverRef = useRef(false);
  // Visual sync: positive draws the playhead and cue highlights earlier, negative later.
  const [visualSyncMs, setVisualSyncMs] = useState(() => {
    try { return Number(localStorage.getItem(VISUAL_SYNC_KEY)) || 0; } catch { return 0; }
  });
  const visualSyncMsRef = useRef(visualSyncMs);
  visualSyncMsRef.current = visualSyncMs;
  useEffect(() => { try { localStorage.setItem(VISUAL_SYNC_KEY, String(visualSyncMs)); } catch { /* private mode */ } }, [visualSyncMs]);
  const isScrubbingRef = useRef(false);
  // While the middle-button hand pan is held, the view is the user's: no page turns.
  const handPanningRef = useRef(false);
  const scrubResumeRef = useRef(false);
  const waveformContainerRef = useRef<HTMLDivElement | null>(null);
  const [copiedType, setCopiedType] = useState<string | null>(null);

  // Pointer-captured marker drag state
  const [draggingMarkerState, setDraggingMarkerState] = useState<{
    markerId: string;
    snappedBeat: BeatGridPoint | null;
  } | null>(null);
  const dragPointerRef = useRef<{
    markerId: string;
    pointerId: number;
    offsetX: number;
    startClientX: number;
    hasExceededThreshold: boolean;
  } | null>(null);
  const suppressNextWaveformClickRef = useRef<boolean>(false);

  // Compile show & run mandatory export validation in real time
  const compiledShow = useMemo(
    () => compileShow(markers, config),
    [markers, config]
  );

  const validationReport = useMemo(
    () => validateCompiledShow(compiledShow),
    [compiledShow]
  );

  const exportBundle = useMemo(() => {
    if (!validationReport.isValid) return null;
    try {
      if (includeCueAppearances || includeMarkerTrack) {
        return generateEnhancedMa3ExportBundle(compiledShow, {
          includeCueAppearances,
          baseAppearancePoolId,
          includeMarkerTrack,
          includeTimecode,
        });
      }
      return generateMa3ExportBundle(compiledShow, { includeTimecode });
    } catch {
      return null;
    }
  }, [compiledShow, validationReport.isValid, includeCueAppearances, baseAppearancePoolId, includeMarkerTrack, includeTimecode]);


  // Lookup map from marker ID to its compiled Cue & Event
  const compiledByMarkerId = useMemo(() => {
    const map = new Map<
      string,
      {
        cueNumber: number;
        eventIndex: number;
        token: string;
        relativeTime: string;
        absoluteSmpte: string;
        ma3Time: string;
        totalFrames: number;
        trigType: CueTrigger;
        trigTimeSeconds?: number;
        followLateSeconds?: number;
        inTimecode: boolean;
      }
    >();
    compiledShow.cues.forEach((cue, i) => {
      const ev = compiledShow.events[i];
      if (ev) {
        map.set(cue.sourceMarkerId, {
          cueNumber: cue.cueNumber,
          eventIndex: ev.eventIndex,
          token: ev.token,
          relativeTime: ev.timing.formattedRelative,
          absoluteSmpte: ev.timing.formattedAbsoluteSmpte,
          ma3Time: ev.timing.formattedMa3Time,
          totalFrames: ev.timing.totalFrames,
          trigType: cue.trigType,
          trigTimeSeconds: cue.trigTimeSeconds,
          followLateSeconds: cue.followLateSeconds,
          inTimecode: ev.inTimecode,
        });
      }
    });
    return map;
  }, [compiledShow]);

  // Tap Tempo State & Tracker
  const tapTrackerRef = useRef<TapTempoTracker>(new TapTempoTracker(8, 2500));
  const [tapFeedback, setTapFeedback] = useState<{ count: number; active: boolean }>({
    count: 0,
    active: false,
  });

  // Pre-Roll / Count-In with Metronome State
  const [countInMode, setCountInMode] = useState<CountInMode>('off');
  const [countInState, setCountInState] = useState<{
    active: boolean;
    currentBeatIndex: number;
  } | null>(null);
  const countInTimeoutRef = useRef<number | null>(null);
  const countInActiveRef = useRef(false);

  const cancelCountIn = useCallback(() => {
    if (countInTimeoutRef.current) {
      clearTimeout(countInTimeoutRef.current);
      countInTimeoutRef.current = null;
    }
    if (countInActiveRef.current) {
      // The music was already scheduled to start after the clicks: take it back.
      countInActiveRef.current = false;
      playheadStore.set(engine.pause());
    }
    setCountInState(null);
  }, [engine, playheadStore]);

  // Clean up count-in timer on unmount
  useEffect(() => {
    return () => {
      if (countInTimeoutRef.current) {
        clearTimeout(countInTimeoutRef.current);
      }
    };
  }, []);

  // Bulk Edit Selection State (Tab 1)
  const [selectedMarkerIds, setSelectedMarkerIds] = useState<Set<string>>(new Set());
  const [bulkCustomFade, setBulkCustomFade] = useState<string>('0');
  const [bulkCustomDelay, setBulkCustomDelay] = useState<string>('0');

  // Prune any dangling selected marker IDs that no longer exist in markers
  useEffect(() => {
    setSelectedMarkerIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(markers.map((m) => m.id));
      let hasDangling = false;
      for (const id of prev) {
        if (!validIds.has(id)) {
          hasDangling = true;
          break;
        }
      }
      if (!hasDangling) return prev;
      const pruned = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) pruned.add(id);
      }
      return pruned;
    });
  }, [markers]);

  // Export Loading States (USB ZIP & LTC WAV)
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [isGeneratingLtc, setIsGeneratingLtc] = useState<boolean>(false);


  // Bulk Edit Callbacks
  const toggleMarkerSelection = useCallback((id: string) => {
    setSelectedMarkerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSelectAllMarkers = useCallback(() => {
    setSelectedMarkerIds(new Set(markers.map((m) => m.id)));
  }, [markers]);

  const handleClearMarkerSelection = useCallback(() => {
    setSelectedMarkerIds(new Set());
  }, []);

  const handleInvertMarkerSelection = useCallback(() => {
    setSelectedMarkerIds((prev) => {
      const next = new Set<string>();
      for (const m of markers) {
        if (!prev.has(m.id)) next.add(m.id);
      }
      return next;
    });
  }, [markers]);

  const handleSelectByCategory = useCallback(
    (cat: MarkerCategory) => {
      const ids = selectMarkersByCategory(markers, cat);
      setSelectedMarkerIds(ids);
    },
    [markers]
  );

  const handleBulkFade = useCallback(
    (seconds: number) => {
      setMarkers((prev) => bulkUpdateFadeIn(prev, selectedMarkerIds, seconds));
    },
    [selectedMarkerIds]
  );

  const handleBulkDelay = useCallback(
    (seconds: number) => {
      setMarkers((prev) => bulkUpdateDelay(prev, selectedMarkerIds, seconds));
    },
    [selectedMarkerIds]
  );

  const handleBulkTrigger = useCallback(
    (trigger: CueTrigger) => {
      setMarkers((prev) => prev.map((m) => (selectedMarkerIds.has(m.id) ? { ...m, trigger: trigger === 'Go' ? undefined : trigger } : m)));
    },
    [selectedMarkerIds]
  );

  const handleBulkNudge = useCallback(
    (deltaSeconds: number) => {
      setMarkers((prev) =>
        bulkNudgeTime(prev, selectedMarkerIds, deltaSeconds, config.songDurationSeconds)
      );
    },
    [selectedMarkerIds, config.songDurationSeconds]
  );

  const handleBulkCategory = useCallback(
    (category: MarkerCategory) => {
      setMarkers((prev) => bulkUpdateCategory(prev, selectedMarkerIds, category));
    },
    [selectedMarkerIds]
  );

  const handleBulkExportEnabled = useCallback(
    (exportEnabled: boolean) => {
      setMarkers((prev) => bulkUpdateExportEnabled(prev, selectedMarkerIds, exportEnabled));
    },
    [selectedMarkerIds]
  );

  /** Cues removed by the last delete, so it can be undone (no confirm dialogs). */
  const [lastDeleted, setLastDeleted] = useState<Marker[] | null>(null);
  const deleteMarkers = (ids: Set<string>) => {
    const removed = markers.filter((m) => ids.has(m.id));
    if (!removed.length) return;
    setLastDeleted(removed);
    setMarkers((prev) => bulkDeleteMarkers(prev, ids));
    setSelectedMarkerIds(new Set());
    setFocusedMarkerId((current) => (current && ids.has(current) ? null : current));
  };
  /** The selected cues, or the focused one when nothing is selected. */
  const cueTargets = (): Set<string> =>
    selectedMarkerIds.size ? new Set(selectedMarkerIds) : focusedMarkerIdRef.current ? new Set([focusedMarkerIdRef.current]) : new Set();
  const copyCueSelection = (ids: Set<string>, cut = false): boolean => {
    const clip = copyCues(markers, ids);
    if (!clip) return false;
    cueClipRef.current = clip;
    setClipSize(clip.cues.length);
    if (cut) deleteMarkers(ids);
    setAgentAction({ project: projectId, text: `${cut ? 'Cut' : 'Copied'} ${clip.cues.length} cue${clip.cues.length === 1 ? '' : 's'} · Ctrl+V pastes at the playhead` });
    return true;
  };
  const pasteCueClip = (atSeconds: number, clip = cueClipRef.current): boolean => {
    if (!clip) return false;
    const pasted = pasteCues(clip, atSeconds, markers, config.songDurationSeconds);
    if (!pasted.length) return false;
    setMarkers((prev) => [...prev, ...pasted].sort((a, b) => a.timestampSeconds - b.timestampSeconds));
    setSelectedMarkerIds(new Set(pasted.map((m) => m.id)));
    setFocusedMarkerId(pasted[0].id);
    setViewport((prev) => ensureTimeVisibleInViewport(prev, pasted[0].timestampSeconds, config.songDurationSeconds));
    setAgentAction({ project: projectId, text: `Pasted ${pasted.length} cue${pasted.length === 1 ? '' : 's'}` });
    return true;
  };
  /** Moves cues together by `seconds`, stopping the group at the start and end of the song. */
  const nudgeCues = (ids: Set<string>, seconds: number) => {
    const moving = markers.filter((m) => ids.has(m.id));
    if (!moving.length) return;
    const times = moving.map((m) => m.timestampSeconds);
    const delta = Math.max(-Math.min(...times), Math.min(config.songDurationSeconds - Math.max(...times), seconds));
    if (Math.abs(delta) < 1e-6) return;
    setMarkers((prev) => prev.map((m) => (ids.has(m.id) ? { ...m, timestampSeconds: Number((m.timestampSeconds + delta).toFixed(3)) } : m)));
  };
  /** Copies right after themselves: the copy starts one beat after the last cue. */
  const duplicateCues = (ids: Set<string>): boolean => {
    const clip = copyCues(markers, ids);
    if (!clip) return false;
    const last = clip.cues[clip.cues.length - 1].timestampSeconds;
    return pasteCueClip(last + getSecondsPerBeat(bpm, timeSignature.unit), clip);
  };
  const undoDelete = useCallback(() => {
    if (!lastDeleted) return;
    setMarkers((prev) => {
      const have = new Set(prev.map((m) => m.id));
      return [...prev, ...lastDeleted.filter((m) => !have.has(m.id))].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
    });
    setSelectedMarkerIds(new Set(lastDeleted.map((m) => m.id)));
    setLastDeleted(null);
  }, [lastDeleted]);
  const handleBulkDelete = () => deleteMarkers(selectedMarkerIds);
  const markersBetween = (start: number, end: number) =>
    new Set(markers.filter((m) => m.timestampSeconds >= start - 1e-6 && m.timestampSeconds < end - 1e-6).map((m) => m.id));

  // Zoom & Pan helpers
  // Zoom from the viewport React holds now (never a copy from the last render, which lost
  // steps when several came in one frame) and stop any page turn that is still gliding.
  const zoomBy = useCallback(
    (multiplier: number | ((zoom: number) => number), anchorSeconds?: number, anchorRatio?: number) => {
      followAnimationRef.current = null;
      const anchor = anchorSeconds ?? currentPlayhead();
      setViewport((prev) => {
        const target = typeof multiplier === 'function' ? multiplier(prev.zoomFactor) : prev.zoomFactor * multiplier;
        return zoomViewportAround(prev, config.songDurationSeconds, target, anchor, anchorRatio);
      });
    },
    [config.songDurationSeconds, currentPlayhead]
  );

  const handleZoom = useCallback(
    (targetZoom: number, anchorSeconds?: number) => zoomBy(() => targetZoom, anchorSeconds),
    [zoomBy]
  );

  const handlePan = useCallback(
    (deltaSeconds: number) => {
      followAnimationRef.current = null;
      setViewport((prev) => panViewport(prev, deltaSeconds, config.songDurationSeconds));
    },
    [config.songDurationSeconds]
  );

  const seekPlayheadTo = useCallback(
    (targetSeconds: number, ensureVisible: boolean = false) => {
      cancelCountIn();
      stopPreview.current?.();
      const clamped = clampMarkerTime(targetSeconds, config.songDurationSeconds);
      engine.seek(clamped);
      playheadStore.set(clamped);
      if (ensureVisible) {
        setViewport((prev) =>
          ensureTimeVisibleInViewport(prev, clamped, config.songDurationSeconds)
        );
      }
    },
    [config.songDurationSeconds, cancelCountIn, engine, playheadStore]
  );

  // Scrubbing: dragging across the timeline moves the playhead continuously. Audio pauses
  // while the pointer is down and picks up from the new spot on release.
  const beginScrub = useCallback(() => {
    if (isScrubbingRef.current) return;
    isScrubbingRef.current = true;
    scrubResumeRef.current = engine.isPlaying && !countInActiveRef.current;
    if (scrubResumeRef.current) playheadStore.set(engine.pause());
  }, [engine, playheadStore]);

  const endScrub = useCallback(() => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    if (scrubResumeRef.current && isPlayingRef.current) engine.play(playheadStore.get());
    scrubResumeRef.current = false;
  }, [engine, playheadStore]);

  // Add a manual marker at current playhead position
  const addManualMarkerAtPlayhead = useCallback(
    (category: MarkerCategory = 'Structure') => {
      const markerTime = clampMarkerTime(currentPlayhead(), config.songDurationSeconds);
      setMarkers((prev) => {
        const nextNum = prev.length + 1;
        const newMarker: Marker = {
          id: `m-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: `${category} Cue ${nextNum}`,
          timestampSeconds: markerTime,
          category,
          origin: 'manual',
          confirmed: true,
          exportEnabled: true,
          fadeInSeconds: category === 'Hit' ? 0 : 1.5,
          delaySeconds: 0,
        };
        return [...prev, newMarker];
      });
      setViewport((prev) =>
        ensureTimeVisibleInViewport(prev, markerTime, config.songDurationSeconds)
      );
    },
    [config.songDurationSeconds, currentPlayhead]
  );

  // Transport Play/Pause toggle with Pre-Roll Count-In support
  const handleTogglePlay = useCallback(() => {
    if (stopPreview.current) { stopPreview.current(); return; }
    if (isPlaying || countInState?.active) {
      cancelCountIn();
      playheadStore.set(engine.pause());
      setIsPlaying(false);
      return;
    }

    if (countInMode !== 'off' && playheadStore.get() <= 0.05) {
      const totalBeats = getCountInTotalBeats(countInMode, timeSignature.beats);
      const secPerBeat = getSecondsPerBeat(bpm, timeSignature.unit);
      // Clicks and the music start are both scheduled on the audio clock, so the song
      // begins exactly one beat after the last click.
      const musicStart = engine.scheduleCountIn(totalBeats, secPerBeat, (index) =>
        getCountInBeatInfo(index, countInMode, timeSignature.beats).isDownbeat
      );
      engine.play(0, musicStart ?? undefined);
      countInActiveRef.current = true;
      setCountInState({ active: true, currentBeatIndex: 0 });

      const ctx = engine.context;
      const firstClick = musicStart !== null && ctx ? musicStart - totalBeats * secPerBeat : null;
      const msUntil = (beat: number) =>
        firstClick !== null && ctx
          ? Math.max(0, (firstClick + beat * secPerBeat - ctx.currentTime) * 1000)
          : beat * secPerBeat * 1000;
      let currentIdx = 0;
      const scheduleNext = () => {
        countInTimeoutRef.current = window.setTimeout(() => {
          currentIdx++;
          if (currentIdx < totalBeats) {
            setCountInState({ active: true, currentBeatIndex: currentIdx });
            scheduleNext();
          } else {
            countInActiveRef.current = false;
            countInTimeoutRef.current = null;
            setCountInState(null);
            setIsPlaying(true);
          }
        }, msUntil(currentIdx + 1));
      };
      scheduleNext();
    } else {
      engine.play(playheadStore.get());
      setIsPlaying(true);
    }
  }, [isPlaying, countInState, countInMode, timeSignature, bpm, cancelCountIn, engine, playheadStore]);

  // Global keyboard shortcuts: Space to Play/Pause, M to drop confirmed marker at playhead
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const modShortcut = mod && !e.altKey && ['a', 'z', 'y', 'c', 'x', 'v', 'd'].includes(e.key.toLowerCase());
      // Alt + Left/Right nudges the selected cues (one beat; with Shift, 10 ms). It also keeps the
      // browser from going back a page.
      const nudge = e.altKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
      if (nudge && !showHome && editorOpen && !projectBusy && projectReady && !isTextEntryTarget(e.target as HTMLElement)
        && !document.querySelector('dialog[open], [aria-modal="true"]')) {
        const ids = cueTargets();
        if (ids.size) {
          e.preventDefault();
          const step = (e.shiftKey ? 0.01 : getSecondsPerBeat(bpm, timeSignature.unit)) * (e.key === 'ArrowRight' ? 1 : -1);
          nudgeCues(ids, step);
        }
        return;
      }
      if (showHome || !editorOpen || projectBusy || !projectReady || (mod && !modShortcut) || e.altKey) return;
      // A modal (the shortcut list, the analysis overlay) keeps every key.
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      // A small popover keeps the keys only while focus is in it. The section menu on the
      // timeline is the exception: Space still plays (and closes it) instead of pressing its first name.
      const popover = (e.target as HTMLElement | null)?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]');
      if (popover && !(e.code === 'Space' && popover.classList.contains('section-menu'))) return;
      const control = e.target as HTMLInputElement | null;
      // A focused dropdown keeps typed letters (jump to an option) and Delete; Space still plays.
      if (!mod && control?.tagName === 'SELECT' && (e.key.length === 1 && e.key !== ' ' || e.key === 'Delete' || e.key === 'Backspace')) return;
      if (modShortcut && !e.repeat && !isTextEntryTarget(control)) {
        const letter = e.key.toLowerCase();
        if (letter === 'c' || letter === 'x' || letter === 'v' || letter === 'd') {
          // Selected text on the page keeps the browser's own copy.
          if ((letter === 'c' || letter === 'x') && window.getSelection()?.toString()) return;
          const handled = letter === 'v' ? pasteCueClip(currentPlayhead())
            : letter === 'd' ? duplicateCues(cueTargets())
            : copyCueSelection(cueTargets(), letter === 'x');
          if (handled || letter === 'd') e.preventDefault();
          return;
        }
        e.preventDefault();
        if (letter === 'a') setSelectedMarkerIds(new Set(markers.map(m => m.id)));
        else {
          setHistory(h => stepCues(h, e.shiftKey || e.key.toLowerCase() === 'y'));
          setLastDeleted(null);
        }
        return;
      }
      if (
        shouldIgnoreGlobalShortcut(
          e.target as HTMLElement | null,
          e.code,
          e.repeat
        )
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      // Keys that a focused control handles itself (a cue flag nudges with arrows, a slider moves).
      const ownsArrows = !!target?.closest?.('.marker-pin-flag, [role="slider"], [role="scrollbar"], [role="radiogroup"], [role="menu"], select, input[type=range], input[type=radio]');
      // Sliders, scrollbars and selects use Home and End for their own first and last value.
      const ownsHomeEnd = !!target?.closest?.('select, input[type=range], [role="slider"], [role="scrollbar"], [role="menu"]');
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const beatJump = (direction: 1 | -1, bar: boolean) => {
        const now = currentPlayhead();
        const points = bar ? beatGrid.filter((p) => p.beat === 1) : beatGrid;
        if (points.length === 0) { seekPlayheadTo(now + direction * (bar ? 4 : 1) * getSecondsPerBeat(bpm, timeSignature.unit), true); return; }
        const next = direction > 0
          ? points.find((p) => p.timestampSeconds > now + 0.02)
          : [...points].reverse().find((p) => p.timestampSeconds < now - 0.02);
        seekPlayheadTo(next ? next.timestampSeconds : direction > 0 ? config.songDurationSeconds : 0, true);
      };

      if (e.code === 'Space') {
        e.preventDefault();
        // A focused button or checkbox would also be pressed on key up; that is cancelled below.
        spaceTookOverRef.current = true;
        handleTogglePlay();
      } else if (key === 'm') {
        e.preventDefault();
        addManualMarkerAtPlayhead('Structure');
      } else if (key === 's' && !e.shiftKey) {
        e.preventDefault();
        setSnapMode((mode) => (mode === 'off' ? (beatGrid.length ? 'beat' : 'off') : 'off'));
      } else if (key === 'g') {
        e.preventDefault();
        setShowBeatGridOverlay((v) => !v);
      } else if (key === 'c') {
        e.preventDefault();
        setMetronomeEnabled((v) => !v);
      } else if (key === 'Home' && !ownsHomeEnd) {
        e.preventDefault();
        seekPlayheadTo(0, true);
      } else if (key === 'End' && !ownsHomeEnd) {
        e.preventDefault();
        seekPlayheadTo(config.songDurationSeconds, true);
      } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && !ownsArrows) {
        e.preventDefault();
        beatJump(key === 'ArrowRight' ? 1 : -1, e.shiftKey);
      } else if (key === '+' || key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        zoomBy(1.5);
      } else if (key === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        zoomBy(1 / 1.5);
      } else if (key === '0' || e.code === 'Numpad0') {
        e.preventDefault();
        handleZoom(1, 0);
      } else if ((key === 'Delete' || key === 'Backspace') && selectedMarkerIds.size > 0) {
        e.preventDefault();
        deleteMarkers(selectedMarkerIds);
      } else if ((key === 'Delete' || key === 'Backspace') && focusedMarkerIdRef.current) {
        e.preventDefault();
        deleteMarkers(new Set([focusedMarkerIdRef.current]));
      } else if (key === 'Escape' && selectedMarkerIds.size > 0) {
        setSelectedMarkerIds(new Set());
      } else if (key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  });

  // Space played or paused on key down; stop the focused button or checkbox from also
  // being pressed when the key comes up.
  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceTookOverRef.current) return;
      spaceTookOverRef.current = false;
      e.preventDefault();
    };
    window.addEventListener('keyup', onKeyUp, true);
    return () => window.removeEventListener('keyup', onKeyUp, true);
  }, []);

  // Non-passive wheel listener on waveform container for Ctrl/Alt+Wheel zoom and Shift+Wheel pan.
  // Wheel events can arrive several times per frame, so they are summed and applied once per frame.
  // Listened on the window and matched to the timeline's current element, so a timeline that
  // re-mounts (project switch, layout change) never keeps a listener on a node that is gone.
  useEffect(() => {
    let pending: { zoom: number; anchorRatio: number; anchorTime: number; panRatio: number } | null = null;
    let rafId = 0;

    const flush = () => {
      rafId = 0;
      const step = pending;
      pending = null;
      if (!step) return;
      // The time under the pointer stays under the pointer.
      if (step.zoom !== 1) zoomBy(step.zoom, step.anchorTime, step.anchorRatio);
      if (step.panRatio !== 0) handlePan(step.panRatio * viewportRef.current.visibleDurationSeconds);
    };
    const queue = () => {
      if (!rafId) rafId = requestAnimationFrame(flush);
    };

    const handleWheel = (e: WheelEvent) => {
      const container = waveformContainerRef.current;
      // Anywhere over the timeline (track names and ruler included), with no click or focus needed.
      // Ctrl + wheel would zoom the whole page in the browser; over the timeline it zooms the song instead.
      const area = container?.closest('.daw-timeline') ?? container;
      if (!container || !area || !(e.target instanceof Node) || !area.contains(e.target)) return;
      const current = viewportRef.current;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const zoomDelta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
        if (zoomDelta === 0) return;
        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        if (!pending || pending.zoom === 1) {
          // Fix the time under the pointer once per frame, from the view on screen.
          pending ??= { zoom: 1, anchorRatio: ratio, anchorTime: 0, panRatio: 0 };
          pending.anchorRatio = ratio;
          pending.anchorTime = viewportRatioToTime(ratio, current, config.songDurationSeconds);
        }
        pending.zoom *= wheelZoomMultiplier(zoomDelta, e.deltaMode);
        queue();
      } else if (
        current.zoomFactor > 1 &&
        (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))
      ) {
        const rawDelta = Math.abs(e.deltaX) > 0 ? e.deltaX : e.deltaY;
        if (rawDelta === 0) return;
        e.preventDefault();
        pending ??= { zoom: 1, anchorRatio: 0, anchorTime: 0, panRatio: 0 };
        pending.panRatio += (rawDelta * (e.deltaMode === 1 ? 33 : 1)) / 320;
        queue();
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [config.songDurationSeconds, zoomBy, handlePan]);

  // Keep the engine in step with isPlaying for callers that only flip the state
  // (Return button, loading audio or a project).
  useEffect(() => {
    if (isPlaying && !engine.isPlaying) engine.play(playheadStore.get());
    if (!isPlaying && engine.isPlaying && !countInActiveRef.current) playheadStore.set(engine.pause());
  }, [isPlaying, engine, playheadStore]);

  useEffect(() => {
    engine.setDuration(config.songDurationSeconds);
  }, [engine, config.songDurationSeconds]);

  // Art-Net timecode to grandMA3 while the song plays, sent by the local server.
  const timecodeOut = useTimecodeOutput({
    baseUrl: location.origin === LOCAL_ANALYSIS_URL ? '' : LOCAL_ANALYSIS_URL,
    isPlaying,
    position: () => engine.position(),
    frameRate: config.frameRate,
    offsetSeconds: config.timecodeOffsetSeconds,
  });

  // What the engine plays: each stem through its own gain, or the full mix.
  useEffect(() => {
    if (playStems && stems.length > 0) {
      const gains = stemGains(stems);
      engine.setTracks(
        stems.flatMap((stem) =>
          stem.audioBuffer ? [{ id: stem.id, buffer: stem.audioBuffer, gain: gains.get(stem.id) ?? 1 }] : []
        )
      );
    } else {
      engine.setTracks(masterBuffer ? [{ id: 'master', buffer: masterBuffer, gain: 1 }] : []);
    }
  }, [engine, stems, masterBuffer, playStems]);

  // Metronome clicks are scheduled ahead on the audio clock by the engine.
  useEffect(() => {
    engine.setMetronome(
      metronomeEnabled
        ? {
            secondsPerBeat: getSecondsPerBeat(bpm, timeSignature.unit),
            beatsPerBar: timeSignature.beats,
            // Click on the beats the timeline shows, not on a fixed BPM counted from 0 s.
            beats: beatGrid.length > 1
              ? [...beatGrid].sort((a, b) => a.timestampSeconds - b.timestampSeconds).map((point) => ({ time: point.timestampSeconds, downbeat: point.beat === 1 }))
              : undefined,
          }
        : null
    );
  }, [engine, metronomeEnabled, bpm, timeSignature, beatGrid]);

  // One animation-frame loop publishes the audio position to the playhead store and turns
  // the page of a zoomed timeline when the playhead reaches its edge.
  useEffect(() => {
    if (!isPlaying && !countInState?.active) return;
    let rafId = 0;
    let previous = engine.position();
    let lastFrame = 0;
    let frameInterval = 16.7;
    const step = (now: number) => {
      const frameGap = lastFrame ? now - lastFrame : 0;
      lastFrame = now;
      if (frameGap > 0 && frameGap < 100) frameInterval += (frameGap - frameInterval) * 0.1;
      const position = engine.position();
      // The engine gives what is heard now; the screen shows this frame a frame later, so draw
      // slightly ahead (plus the user's sync offset). Cue highlights read the same value.
      const shown = engine.isPlaying
        ? Math.max(0, Math.min(config.songDurationSeconds, position + displayLeadSeconds(frameInterval, visualSyncMsRef.current)))
        : position;
      if (!isScrubbingRef.current) playheadStore.set(shown);
      if (isPlaying && engine.hasReachedEnd()) {
        playheadStore.set(engine.pause());
        setIsPlaying(false);
        return;
      }
      const follow = handPanningRef.current ? null : followAnimationRef.current;
      if (follow) {
        // Glide the page turn, but jump straight there if the machine can't keep up.
        const t = frameGap > 28 ? 1 : Math.min(1, (now - follow.startMs) / 240);
        const eased = 1 - Math.pow(1 - t, 3);
        const startSeconds = follow.from + (follow.to - follow.from) * eased;
        setViewport((prev) => ({
          ...prev,
          startSeconds: Math.max(0, Math.min(Math.max(0, config.songDurationSeconds - prev.visibleDurationSeconds), startSeconds)),
        }));
        if (t >= 1) followAnimationRef.current = null;
      } else if (isPlaying && !isScrubbingRef.current && !dragPointerRef.current && !handPanningRef.current) {
        const next = followPlayheadViewport(viewportRef.current, previous, position, config.songDurationSeconds);
        if (next) {
          followAnimationRef.current = { from: viewportRef.current.startSeconds, to: next.startSeconds, startMs: now };
        }
      }
      previous = position;
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      followAnimationRef.current = null;
    };
  }, [isPlaying, countInState?.active, engine, playheadStore, config.songDurationSeconds]);

  // Handle Audio Upload & Analysis
  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await loadAudioFile(file);
  };

  /** Loads a full mix into the open project, draws it and starts the analysis. */
  async function loadAudioFile(file: File, keepTitle = false, analyze = true): Promise<number | null> {

    setIsPlaying(false);
    playheadStore.set(engine.pause());
    setAudioFileName(file.name);
    playbackBlob.current = file;
    const epoch = projectEpoch.current;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const audioCtx = new AudioContext();
      const decoded = await audioCtx.decodeAudioData(arrayBuffer);
      const analysis = await analyzeAudioBuffer(decoded);
      await audioCtx.close();
      if (epoch !== projectEpoch.current) return null;

      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const newDuration = Number(analysis.durationSeconds.toFixed(3));
      setWaveformPeaks(analysis.waveformPeaks);
      setMasterBuffer(decoded);
      setPlayStems(false);
      setMasterDetail(detailFromBuffer(decoded));
      setBeatGrid(analysis.beatGrid);
      setBpm(analysis.estimatedBpm);
      setHistory(cueHistory([]));

      setStagedCandidates([]);
      songAnalysisRef.current = null;
      appliedAnalysisRef.current = null;
      sectionNamesRef.current.clear();
      trimUndoRef.current = null;
      setCanUndoTrim(false);
      setTrimMessage('');
      // The chart stays: it may have come first (new project, Import tab). Its tempo check skips a mismatch.
      setSongSections([]);
      if (analyze) void runModelAnalysis(decoded, epoch, analysisMode, [], 'song');

      engine.seek(0);
      playheadStore.set(0);
      setViewport(computeZoomedViewport(newDuration, 1, 0));
      setConfig((prev) => ({
        ...prev,
        songTitle: keepTitle ? prev.songTitle : cleanTitle || prev.songTitle,
        // A project created with a name keeps the names derived from it.
        sequenceName: keepTitle ? prev.sequenceName : `${cleanTitle}_Seq`,
        timecodeName: keepTitle ? prev.timecodeName : `${cleanTitle}_TC`,
        songDurationSeconds: newDuration,
      }));
      return newDuration;
    } catch (err) {
      console.error('Failed to decode audio file:', err);
      setProjectError('Could not read that audio file. Try WAV, MP3, FLAC or AIFF.');
      return null;
    }
  }

  // Handle Multi-Stem File Uploads (Multiple audio files: Drums, Bass, Vocals, Synths, etc.)
  const handleStemUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0 || isAnalyzingStems) return;
    await importStemFiles(files);
  };

  /**
   * Decode stem files, add them to the project and analyze. A new project passes what it already
   * has (no stems, the mix it just loaded) because the state of this render is from the old project.
   */
  async function importStemFiles(files: File[], current: { stems: AudioStem[]; hasAudio: boolean; duration: number } = {
    stems, hasAudio: !!masterBuffer || stems.some((stem) => stem.audioBuffer), duration: config.songDurationSeconds,
  }) {

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    const audioCtx = audioContextRef.current;
    const newStems: AudioStem[] = [];
    const epoch = projectEpoch.current;

    // A project with no audio yet has a placeholder length; the stems set the real one.
    let maxDuration = current.hasAudio ? current.duration : 0;
    setAnalysisRun({ startedAt: Date.now(), importing: { done: 0, total: files.length }, status: null });

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setAnalysisRun((prev) => prev && { ...prev, importing: { done: i, total: files.length } });
      try {
        const arrayBuffer = await file.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuffer);
        const stemType = inferStemType(file.name);
        const peaks = extractWaveformPeaks(decoded.getChannelData(0));
        const duration = Number(decoded.duration.toFixed(3));
        if (duration > maxDuration) {
          maxDuration = duration;
        }

        const stemId = crypto.randomUUID();
        const stemName = defaultStemName(stemType, file.name, [...current.stems, ...newStems].map((s) => s.name));

        newStems.push({
          id: stemId,
          name: stemName,
          fileName: file.name,
          stemType,
          audioBuffer: decoded,
          waveformPeaks: peaks,
          durationSeconds: duration,
          volume: 1.0,
          muted: false,
          solo: false,
          color: STEM_COLORS[stemType],
          candidates: [],
        });
      } catch (err) {
        console.error(`Failed to decode stem file ${file.name}:`, err);
      }
    }

    if (epoch !== projectEpoch.current || newStems.length === 0 || analysisMode !== 'structure') setAnalysisRun(null);
    if (epoch !== projectEpoch.current) return;
    if (newStems.length > 0) {
      const combined = [...current.stems, ...newStems];
      rebuildCompositeFromStems(combined, true);
      setPlayStems(true);
      setConfig((prev) => ({ ...prev, songDurationSeconds: maxDuration }));
      setViewport(computeZoomedViewport(maxDuration, 1, 0));
      setActiveTab(analysisMode === 'structure' ? 'candidate-shelf' : 'stems');
      publishAnalysis(combined, analysisMode);
    }
  }

  // The composite mix only feeds the master waveform, analysis and the saved project; playback
  // uses the stems directly. Rebuilding it is expensive, so mixer moves are debounced.
  const compositeTimerRef = useRef<number | null>(null);
  const compositeGenerationRef = useRef(0);
  useEffect(() => () => {
    if (compositeTimerRef.current) window.clearTimeout(compositeTimerRef.current);
  }, []);
  const rebuildCompositeFromStems = useCallback(
    (currentStems: AudioStem[], immediate = false) => {
      if (compositeTimerRef.current) window.clearTimeout(compositeTimerRef.current);
      compositeTimerRef.current = null;
      const generation = ++compositeGenerationRef.current;
      const rebuild = () => {
        void buildCompositeSliced(currentStems, () => generation !== compositeGenerationRef.current)
          .then((composite) => {
            if (!composite || generation !== compositeGenerationRef.current) return;
            setMasterDetail(composite.detail);
            setWaveformPeaks(composite.peaks);
            playbackBlob.current = composite.wav;
            setAudioFileName(`Multi-Stem Mix (${currentStems.length} Stems)`);
          })
          .catch((error) => {
            if (!(error instanceof CompositeCancelled)) console.error('Failed to mix stems:', error);
          });
      };
      if (immediate) rebuild();
      else compositeTimerRef.current = window.setTimeout(rebuild, 400);
    },
    []
  );

  const handleToggleStemMute = useCallback(
    (stemId: string) => {
      setStems((prev) => {
        const next = prev.map((s) => (s.id === stemId ? { ...s, muted: !s.muted } : s));
        rebuildCompositeFromStems(next);
        return next;
      });
    },
    [rebuildCompositeFromStems]
  );

  const handleToggleStemSolo = useCallback(
    (stemId: string) => {
      setStems((prev) => {
        const next = prev.map((s) => (s.id === stemId ? { ...s, solo: !s.solo } : s));
        rebuildCompositeFromStems(next);
        return next;
      });
    },
    [rebuildCompositeFromStems]
  );

  const handleStemVolumeChange = useCallback(
    (stemId: string, volume: number) => {
      setStems((prev) => {
        const next = prev.map((s) => (s.id === stemId ? { ...s, volume } : s));
        rebuildCompositeFromStems(next);
        return next;
      });
    },
    [rebuildCompositeFromStems]
  );

  /** Learned from what the user confirms and dismisses: kinds held back from this analysis. */

  /** Take suggestions off the list; one confirmed or dismissed by hand also teaches CueForge. */
  const removeCandidates = (ids: Set<string>, _verdict?: Verdict) => {
    ids.forEach((id) => reviewedCandidateIds.current.add(id));
    setStagedCandidates((prev) => prev.filter((candidate) => !ids.has(candidate.id)));
    setStems((prev) => removeReviewedCandidates(prev, ids));
  };

  function stemInputs(list: AudioStem[]): StemInput[] {
    const hasParts = ['bass', 'drums'].every(role => list.some(s => s.audioBuffer && s.stemType === role));
    return list.filter(stem => stem.audioBuffer && !(hasParts && /(?:^|[-_ ])instrumental\.\w+$/i.test(stem.fileName ?? ''))).map((stem) => ({
      type: stem.stemType,
      name: stem.fileName ?? stem.name,
      sampleRate: stem.audioBuffer!.sampleRate,
      channels: Array.from({ length: stem.audioBuffer!.numberOfChannels }, (_, i) => stem.audioBuffer!.getChannelData(i)),
    }));
  }

  function withSectionNames<S extends TimelineSection, T extends { sections: S[] }>(analysis: T): T {
    const names = sectionNamesRef.current;
    if (!names.size) return analysis;
    return { ...analysis, sections: analysis.sections.map((s) => ({ ...s, label: names.get(sectionKey(s.start)) ?? s.label })) };
  }

  /** The user named a section: relabel it on the timeline and in the suggestions still waiting for review. */
  function renameSection(start: number, label: string) {
    sectionNamesRef.current.set(sectionKey(start), label);
    setSongSections((prev) => prev.map((s) => (sectionKey(s.start) === sectionKey(start) ? { ...s, label } : s)));
    const applied = appliedAnalysisRef.current;
    if (!applied) return;
    const renamed = withSectionNames(applied);
    appliedAnalysisRef.current = renamed;
    const fresh = new Map(toStructureCandidates(renamed, analysisSensitivity).map((c) => [c.id, c]));
    setStagedCandidates((prev) => prev.map((c) => fresh.get(c.id) ?? c));
  }

  /** A cue takes the colour of the section it falls in; outside any section, its category colour. */
  const cueColor = (m: Marker) => {
    const section = sectionAt(songSections, m.timestampSeconds);
    return section ? sectionColor(section.label) : CATEGORY_COLORS[m.category];
  };

  /** Remove a section: the previous one (or the next, for the first) takes over its time. */
  function removeSection(start: number) {
    setSongSections((prev) => {
      const i = prev.findIndex((s) => sectionKey(s.start) === sectionKey(start));
      if (i < 0) return prev;
      const next = prev.slice();
      const [gone] = next.splice(i, 1);
      if (i > 0) next[i - 1] = { ...next[i - 1], end: gone.end };
      else if (next.length) next[0] = { ...next[0], start: gone.start };
      return next;
    });
  }

  /** Move the boundary at `start` (end of the previous section, start of this one) and the section cue on it. */
  function moveSectionBoundary(start: number, to: number) {
    const i = songSections.findIndex((s) => sectionKey(s.start) === sectionKey(start));
    if (i <= 0) return;
    const prev = songSections[i - 1];
    const cur = songSections[i];
    const t = Math.min(cur.end - 0.1, Math.max(prev.start + 0.1, to));
    const names = sectionNamesRef.current;
    const name = names.get(sectionKey(start));
    if (name !== undefined) { names.delete(sectionKey(start)); names.set(sectionKey(t), name); }
    setSongSections((list) => list.map((s, k) => (k === i - 1 ? { ...s, end: t } : k === i ? { ...s, start: t } : s)));
    setMarkers((list) => list
      .map((m) => (m.origin === 'analysis' && Math.abs(m.timestampSeconds - start) < 0.1 ? { ...m, timestampSeconds: t } : m))
      .sort((x, y) => x.timestampSeconds - y.timestampSeconds));
  }

  /** Snap a section boundary to the beat grid (bars in bar mode) while dragging it. */
  const snapSectionTime = (t: number) => {
    if (snapMode === 'off' || !beatGrid.length) return t;
    const grid = snapMode === 'bar' ? beatGrid.filter((p) => p.beat === 1) : beatGrid;
    return snapTimeToBeatGrid(t, grid, true, config.songDurationSeconds, snapMode === 'bar' ? 1 : 0.18).timestampSeconds;
  };

  /** A chart for this recording has its tempo (or double/half of it) within 6 %. Charts without a tempo pass. */
  function chartTempoFits(chart: ParsedChart, bpm: number): boolean {
    if (!chart.bpm || !(bpm > 0)) return true;
    return [0.5, 1, 2].some((k) => Math.abs(bpm * k - chart.bpm!) / chart.bpm! <= 0.06);
  }

  /** Name the sections from the song's chart, when there is one and it fits what the audio shows. */
  function withChart(analysis: SongAnalysis): SongAnalysis {
    const chart = songChartRef.current;
    if (!chart || !analysis.sections.length) return analysis;
    if (!chartTempoFits(chart, analysis.bpm)) return analysis;
    const barSeconds = analysis.bpm > 0 ? (60 / analysis.bpm) * analysis.beatsPerBar : 0;
    const sections = alignToSequence(analysis.sections, chartSequence(chart), barSeconds, undefined, analysis.downbeats);
    return sections ? { ...analysis, sections } : analysis;
  }

  /** Read a chord chart PDF; null (with a message) when it has no sections or cannot be read. */
  async function readChartFile(file: File): Promise<ParsedChart | null> {
    try {
      const chart = await readChartPdf(file);
      if (chart.sections.length) return chart;
      setAnalysisMessage(`No sections found in ${file.name}. CueForge reads chord charts with section headings (Intro, Verse, Chorus…).`);
    } catch (error) {
      console.warn('[CueForge] chart could not be read', error);
      setAnalysisMessage(`${file.name} could not be read as a chart. Try the PDF export from Planning Center.`);
    }
    return null;
  }

  /** Add (or remove, with null) the chord chart from a PDF and re-apply the analysis we already have. */
  async function loadSongChart(file: File | null) {
    if (!file) { applySongChart(null); return; }
    const chart = await readChartFile(file);
    if (chart) applySongChart(chart, file.name);
  }

  /** Use this chart (read from a PDF or corrected by hand) and re-apply the analysis we already have. */
  function applySongChart(chart: ParsedChart | null, source = 'the chart') {
    songChartRef.current = chart;
    setSongChart(chart);
    const base = songAnalysisRef.current;
    if (!base) {
      if (chart) setAnalysisMessage('Chart added. It will name the sections when you analyze the song.');
      return;
    }
    if (songAnalysisSourceRef.current.startsWith('stems:')) publishAnalysis(stems, 'structure');
    else applySongAnalysis(base, 'structure');
    if (!chart) return;
    if (!chartTempoFits(chart, base.bpm)) setAnalysisMessage(`The chart says ${chart.bpm} BPM but the audio plays at ${base.bpm.toFixed(1)} BPM, so it may be another version of the song. CueForge kept its own section names.`);
    else if (withChart(base).sections === base.sections) setAnalysisMessage('The chart does not match the sections heard in the audio, so CueForge kept its own names. Check the chart\'s sections, or rename sections on the timeline.');
    else setAnalysisMessage(`Sections named from the chart (${chart.title ?? source}). The audio still sets where they start; rename any on the timeline.`);
  }

  function changeDetail(value: React.SetStateAction<number>) {
    const detail = typeof value === 'function' ? value(analysisSensitivity) : value;
    setAnalysisSensitivity(detail);
    if (analysisMode !== 'structure') return;
    const cached = appliedAnalysisRef.current;
    if (!cached) {
      setAnalysisMessage('Analyze the song once to preview detail changes.');
      return;
    }
    const next = toStructureCandidates(withSensitivity(cached, detail), detail)
      .filter(c => !c.id.startsWith('ml:section:') && !reviewedCandidateIds.current.has(c.id)
        && !markers.some(m => isAcceptedSuggestion(m, c)));
    setStagedCandidates(next);
    setAnalysisMessage(next.length + ' suggestions at ' + (1 + Math.round(detail * 4)) + ' / 5 detail');
  }

  /** Show the model result: real beat grid, tempo and meter; section suggestions in structure mode. */
  function applySongAnalysis(base: SongAnalysis, mode: AnalysisMode, stemList: AudioStem[] = []) {
    const tuned = withSensitivity(base, analysisSensitivity);
    const refined = stemList.length ? refineWithStems(tuned, stemInputs(stemList), analysisSensitivity) : tuned;
    const analysis = withSectionNames(instrumentalSections(withChart(refined)));
    appliedAnalysisRef.current = analysis;
    setBeatGrid(toBeatGridPoints(analysis));
    if (analysis.bpm > 0) setBpm(Math.round(analysis.bpm * 10) / 10);
    setTimeSignature({ beats: analysis.beatsPerBar, unit: 4 });
    setSongSections(analysis.sections);
    if (mode !== 'structure') return;
    const all = toStructureCandidates(analysis, analysisSensitivity);
    // Every section gets its cue straight away; drops, builds and the like stay as suggestions to review.
    const sectionCues = all.filter((c) => c.id.startsWith('ml:section:'));
    const pendingSections = sectionCues.filter(c => !reviewedCandidateIds.current.has(c.id));
    const candidates = all.filter(c => !c.id.startsWith('ml:section:') && !reviewedCandidateIds.current.has(c.id)
      && !markers.some(m => isAcceptedSuggestion(m, c)));
    sectionCues.forEach((c) => reviewedCandidateIds.current.add(c.id));
    if (sectionCues.length) {
      setMarkers((prev) => {
        // Section cues made by an earlier analysis follow the section's current name (e.g. after adding a chart).
        prev = prev.map((m) => {
          if (!isSectionCue(m)) return m;
          const cue = sectionCues.find((c) => Math.abs(m.timestampSeconds - c.timestampSeconds) < 0.1);
          const fromAnalysis = cue?.suggestedLabel.replace(/ \(suggested\)$/, '');
          const timestampSeconds = cue?.openingKick ? cue.timestampSeconds : m.timestampSeconds;
          if (!fromAnalysis) return m;
          // A name the user typed stays; only the remembered analysis name follows.
          const renamedByUser = m.analysisLabel !== undefined && m.label !== m.analysisLabel;
          const label = renamedByUser ? m.label : fromAnalysis;
          return label !== m.label || timestampSeconds !== m.timestampSeconds || m.analysisLabel !== fromAnalysis
            ? { ...m, label, timestampSeconds, analysisLabel: fromAnalysis } : m;
        });
        const fresh = pendingSections
          .filter((c) => !prev.some(m => Math.abs(m.timestampSeconds - c.timestampSeconds) < 0.1 || (isSectionCue(m) && m.label === c.suggestedLabel.replace(/ \(suggested\)$/, '') && Math.abs(m.timestampSeconds - c.timestampSeconds) < 0.35)))
          .map((c) => promoteCandidateToMarker(c));
        return fresh.length ? [...prev, ...fresh].sort((x, y) => x.timestampSeconds - y.timestampSeconds) : prev;
      });
    }
    setStagedCandidates(candidates);
    const source = stemList.length ? ` · refined with ${stemList.length} stems` : '';
    setAnalysisMessage(`${sectionCues.length} section cues detected, ${candidates.length} suggestions · ${analysis.bpm.toFixed(1)} BPM, ${analysis.beatsPerBar}/4${source}. Confirm ✓ or dismiss ✕ each one here or on the timeline; only confirmed cues are exported.`);
  }

  async function runModelAnalysis(buffer: AudioBuffer, epoch: number, mode: AnalysisMode, stemList: AudioStem[], source: string) {
    const run = ++modelRunRef.current;
    const current = () => run === modelRunRef.current && epoch === projectEpoch.current;
    setAnalysisMessage('Analyzing beats and structure…');
    setAnalysisRun((prev) => ({
      startedAt: prev?.startedAt ?? Date.now(),
      importing: prev?.importing && { done: prev.importing.total, total: prev.importing.total },
      status: null,
    }));
    try {
      const analysis = await analyzeSongWithModels(buffer, {
        sensitivity: analysisSensitivity,
        onStatus: (status) => {
          if (!current()) return;
          setAnalysisMessage(describeStatus(status));
          setAnalysisRun((prev) => prev && { ...prev, status });
        },
        onPartial: (partial) => {
          if (!current()) return;
          if (partial.stage === 'beats') {
            setBeatGrid(toBeatGridPoints(partial));
            if (partial.bpm > 0) setBpm(Math.round(partial.bpm * 10) / 10);
            setTimeSignature({ beats: partial.beatsPerBar, unit: 4 });
            setShowBeatGridOverlay(true);
            setAnalysisRun((prev) => prev && { ...prev, bpm: partial.bpm, beatsPerBar: partial.beatsPerBar });
          } else {
            setSongSections(withSectionNames(partial).sections);
            setAnalysisRun((prev) => prev && { ...prev, sections: partial.sections.filter((x) => x.label !== 'Silence').length });
          }
        },
      });
      if (!current()) return;
      songAnalysisRef.current = analysis;
      songAnalysisSourceRef.current = source;
      applySongAnalysis(analysis, mode, stemList);
      if (mode === 'structure') setActiveTab('candidate-shelf');
    } catch (error) {
      if (error instanceof AnalysisSuperseded || !current()) return;
      console.error('Model analysis failed:', error);
      // Fall back to the basic energy-based suggestions so the user still gets something.
      if (mode === 'structure') {
        const inputs = stemList.length ? stemList : [masterAnalysisStem(buffer)];
        const pending = (candidate: TransientCandidate) => !reviewedCandidateIds.current.has(candidate.id);
        setStagedCandidates(analyzeStructure(inputs, { bpm, beats: timeSignature.beats, unit: timeSignature.unit, sensitivity: analysisSensitivity }).filter(pending));
      }
      setAnalysisMessage(modelFailureMessage(error));
    } finally {
      if (run === modelRunRef.current) setAnalysisRun(null);
    }
  }

  const handleCancelAnalysis = () => {
    modelRunRef.current++;
    cancelSongAnalysis();
    setAnalysisRun(null);
    setAnalysisMessage('Analysis stopped. Use "Analyze again" to restart it.');
  };

  const confirmSuggestion = (id: string) => {
    const candidate = stagedCandidates.find((c) => c.id === id);
    if (!candidate) return;
    setMarkers((prev) => [...prev, promoteCandidateToMarker(candidate)]);
    removeCandidates(new Set([id]), 'accepted');
  };

  /** Structure with stems: the models run on the plain sum of the stems, then the stems refine the result. */
  async function runStemModelAnalysis(stemList: AudioStem[]) {
    const source = 'stems:' + stemList.map((stem) => stem.id).sort().join('|');
    if (songAnalysisRef.current && songAnalysisSourceRef.current === source) {
      applySongAnalysis(songAnalysisRef.current, 'structure', stemList);
      return;
    }
    const mix = mixStems(stemInputs(stemList));
    if (!mix) return;
    const buffer = new AudioBuffer({ length: mix.channels[0].length, numberOfChannels: 1, sampleRate: mix.sampleRate });
    buffer.copyToChannel(mix.channels[0], 0);
    await runModelAnalysis(buffer, projectEpoch.current, 'structure', stemList, source);
  }

  function masterAnalysisStem(buffer: AudioBuffer): AudioStem {
    return { id: 'master', name: 'Full mix', stemType: 'custom', audioBuffer: buffer, waveformPeaks: [],
      durationSeconds: buffer.duration, volume: 1, muted: false, solo: false, color: '#aaa', candidates: [] };
  }

  function publishAnalysis(inputs: AudioStem[], mode: AnalysisMode, masterOnly = false) {
    const pending = (candidate: TransientCandidate) => !reviewedCandidateIds.current.has(candidate.id);
    const updated = inputs.map(stem => ({ ...stem, candidates: [] }));
    // With stems in structure mode the models produce the suggestions (see runStemModelAnalysis).
    const viaModels = mode === 'structure' && !masterOnly && inputs.length > 0 && typeof AudioBuffer !== 'undefined';
    const candidates = viaModels ? []
      : analyzeStructure(inputs, { bpm, beats: timeSignature.beats, unit: timeSignature.unit, sensitivity: analysisSensitivity }).filter(pending);
    if (!masterOnly) setStems(updated);
    setStagedCandidates(candidates.sort((a, b) => a.timestampSeconds - b.timestampSeconds));
    setAnalysisMessage(candidates.length + ' suggestions');
    // Quick stem-only suggestions show first; the model-based ones replace them when ready.
    if (viaModels) void runStemModelAnalysis(inputs);
  }

  const handleStemTypeChange = (stemId: string, newType: StemType) => {
    publishAnalysis(stems.map((stem) => stem.id === stemId ? { ...stem, stemType: newType, color: STEM_COLORS[newType] } : stem), analysisMode);
  };

  const handleReanalyzeStems = async (mode: AnalysisMode = analysisMode) => {
    if (isAnalyzingStems) return;
    setIsAnalyzingStems(true);
    setAnalysisMessage('Analyzing musical changes…');
    const epoch = projectEpoch.current;
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      if (stems.length) publishAnalysis(stems, mode);
      else if (mode === 'structure' && songAnalysisRef.current) {
        // Models already ran on this song: only the drop/build rules depend on sensitivity.
        applySongAnalysis(songAnalysisRef.current, mode);
      } else if (playbackBlob.current) {
        const context = new AudioContext();
        try {
          const buffer = await context.decodeAudioData(await playbackBlob.current.arrayBuffer());
          if (epoch === projectEpoch.current) {
            if (mode === 'structure') await runModelAnalysis(buffer, epoch, mode, [], 'song');
            else publishAnalysis([masterAnalysisStem(buffer)], mode, true);
          }
        } finally { await context.close(); }
      }
    } catch {
      setAnalysisMessage('Analysis failed. Your existing markers are unchanged.');
    } finally { setIsAnalyzingStems(false); }
  };

  const handleRemoveStem = useCallback(
    (stemId: string) => {
      setStagedCandidates((prev) => prev.filter((c) => c.sourceStemId !== stemId && c.eventKind !== 'section'));
      setAnalysisMessage('Sources changed. Analyze again to update section suggestions.');
      setStems((prev) => {
        const next = prev.filter((s) => s.id !== stemId);
        if (next.length > 0) {
          rebuildCompositeFromStems(next);
        }
        return next;
      });
    },
    [rebuildCompositeFromStems]
  );

  const handleDawFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const result = importMarkersFromFileContent(text, file.name, {
        frameRate: config.frameRate,
        bpm,
      });

      if (result.project) {
        const importedProject = result.project;
        await runProjectAction(async () => {
          await persistCurrentProject();
          await applyProject(makeProjectSnapshot(importedProject));
        });
      } else if (result.markers.length > 0) {
        setMarkers(result.markers);
        const maxTime = Math.max(...result.markers.map((m) => m.timestampSeconds));
        if (maxTime > config.songDurationSeconds) {
          setConfig((prev) => ({
            ...prev,
            songDurationSeconds: Number((maxTime + 10).toFixed(3)),
          }));
        }
      }
      setActiveTab('markers');
    } catch (err) {
      alert(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadProject = () => runProjectAction(async () => {
    const snapshot = latestProject.current!;
    downloadArchive(snapshot, await exportProjectArchive(snapshot));
    setProjectStatus('Project downloaded with audio and stems.');
  });

  function downloadArchive(snapshot: ProjectSnapshot, archive: Blob) {
    const url = URL.createObjectURL(archive);
    const link = document.createElement('a');
    link.href = url;
    link.download = (snapshot.project.config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project') + '.cueforge';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** The built-in demo as a fresh project; it never overwrites a saved one. */
  const demoProject = () => makeProjectSnapshot({
    config: { ...config, songTitle: 'Demo show', sequenceName: 'Solaris_Seq', timecodeName: 'Solaris_TC', songDurationSeconds: defaultDemo.durationSeconds },
    markers: defaultDemo.markers, beatGrid: defaultDemo.beatGrid, waveformPeaks: defaultDemo.waveformPeaks,
    bpm: defaultDemo.bpm, timeSignature: { beats: 4, unit: 4 } });

  /** Saves whatever is open, loads `next` into the editor and saves it right away. */
  async function switchToProject(next: ProjectSnapshot) {
    await persistCurrentProject();
    await applyProject(next);
    editorOpenRef.current = true;
    setEditorOpen(true);
    setShowHome(false);
    savedSnapshot.current = undefined;
    await saveLibraryProject(next);
    setProjectList(await listLibraryProjects());
  }

  /** What a cut changed, so it can be undone. */
  const trimUndoRef = useRef<null | {
    masterBuffer: AudioBuffer | null; masterDetail?: WaveformDetail; playback?: Blob; audioName: string; waveformPeaks: number[];
    stems: AudioStem[]; markers: Marker[]; beatGrid: BeatGridPoint[]; sections: TimelineSection[]; candidates: TransientCandidate[];
    duration: number; analysis: SongAnalysis | null; applied: SongAnalysis | null;
  }>(null);
  const [canUndoTrim, setCanUndoTrim] = useState(false);
  const [trimMessage, setTrimMessage] = useState('');

  /** Cut the song (mix and stems) to `range`; cues, grid, sections and suggestions move with it. */
  const trimEditor = useTrimRange(config.songDurationSeconds, projectId, trimOpen);
  const hasTrimAudio = Boolean(masterBuffer || stems.some(s=>s.audioBuffer));
  function trimSong(range: TrimRange) {
    stopPreview.current?.();
    const end = Math.min(range.end, config.songDurationSeconds);
    const start = Math.max(0, Math.min(range.start, end));
    if (end - start < 1) { setTrimMessage('The part to keep must be at least one second long.'); return; }
    const cut = { start, end };
    setIsPlaying(false);
    engine.pause();
    trimUndoRef.current = { masterBuffer, masterDetail, playback: playbackBlob.current, audioName: audioFileName, waveformPeaks,
      stems, markers, beatGrid, sections: songSections, candidates: stagedCandidates, duration: config.songDurationSeconds,
      analysis: songAnalysisRef.current, applied: appliedAnalysisRef.current };
    setCanUndoTrim(true);
    const peakCount = waveformPeaks.length || 600;
    if (masterBuffer) {
      const sliced = sliceAudioBuffer(masterBuffer, cut);
      setMasterBuffer(sliced);
      setMasterDetail(detailFromBuffer(sliced));
      setWaveformPeaks(extractWaveformPeaks(sliced.getChannelData(0), peakCount));
      playbackBlob.current = wavFromChannels(Array.from({ length: sliced.numberOfChannels }, (_, i) => sliced.getChannelData(i)), sliced.sampleRate);
    }
    const cutStems = stems.map((stem) => {
      if (!stem.audioBuffer) return { ...stem, candidates: trimCandidates(stem.candidates, cut) };
      const sliced = sliceAudioBuffer(stem.audioBuffer, cut);
      return { ...stem, audioBuffer: sliced, durationSeconds: sliced.duration, waveformPeaks: extractWaveformPeaks(sliced.getChannelData(0), stem.waveformPeaks.length || 600), candidates: trimCandidates(stem.candidates, cut) };
    });
    setStems(cutStems);
    if (!masterBuffer && cutStems.some((s) => s.audioBuffer)) rebuildCompositeFromStems(cutStems, true);
    setMarkers((prev) => trimMarkers(prev, cut));
    setBeatGrid((prev) => trimBeatGrid(prev, cut));
    setSongSections((prev) => trimSections(prev, cut));
    setStagedCandidates((prev) => trimCandidates(prev, cut));
    // The analysis was on the uncut song: the grid and sections above carry it; analyze again for the rest.
    songAnalysisRef.current = null;
    appliedAnalysisRef.current = null;
    sectionNamesRef.current.clear();
    const duration = Number((end - start).toFixed(3));
    setConfig((prev) => ({ ...prev, songDurationSeconds: duration }));
    engine.seek(0); playheadStore.set(0);
    setViewport(computeZoomedViewport(duration, 1, 0));
    setTrimMessage(`Cut to ${start.toFixed(2)}–${end.toFixed(2)} s of the original. Cues, beat grid and sections moved with it; analyze again for new suggestions.`);
  }

  function undoTrim() {
    stopPreview.current?.();
    const before = trimUndoRef.current;
    if (!before) return;
    setIsPlaying(false);
    engine.pause();
    setMasterBuffer(before.masterBuffer);
    setMasterDetail(before.masterDetail);
    playbackBlob.current = before.playback;
    setAudioFileName(before.audioName);
    setWaveformPeaks(before.waveformPeaks);
    setStems(before.stems);
    setMarkers(before.markers);
    setBeatGrid(before.beatGrid);
    setSongSections(before.sections);
    setStagedCandidates(before.candidates);
    songAnalysisRef.current = before.analysis;
    appliedAnalysisRef.current = before.applied;
    setConfig((prev) => ({ ...prev, songDurationSeconds: before.duration }));
    engine.seek(0); playheadStore.set(0);
    setViewport(computeZoomedViewport(before.duration, 1, 0));
    trimUndoRef.current = null;
    setCanUndoTrim(false);
    setTrimMessage('Cut undone.');
  }

  const handleOpenDemo = () => runProjectAction(() => switchToProject(demoProject()));

  const handleCreateProject = ({ name, audio, stems: stemFiles = [], chart: chartFile }: NewProjectRequest) => runProjectAction(async () => {
    const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'Untitled';
    await switchToProject(makeProjectSnapshot({
      config: { ...config, songTitle: name, sequenceName: `${safe}_Seq`, timecodeName: `${safe}_TC`, songDurationSeconds: 60, allowOverwriteExistingObjects: false },
      markers: [], beatGrid: [], bpm: 120, timeSignature: { beats: 4, unit: 4 }, waveformPeaks: [] }));
    setAudioFileName(audio ? audio.name : 'No audio yet');
    // Before the audio: the first analysis already names the sections from it.
    const chart = chartFile ? await readChartFile(chartFile) : null;
    if (chart) { songChartRef.current = chart; setSongChart(chart); }
    setActiveTab(audio || stemFiles.length ? 'candidate-shelf' : 'stems');
    if (!stemFiles.length) {
      if (audio) void loadAudioFile(audio, true);
      return;
    }
    // With stems, one analysis on the stems (they separate the parts better than the server can).
    void (async () => {
      const duration = audio ? await loadAudioFile(audio, true, false) : null;
      await importStemFiles(stemFiles, { stems: [], hasAudio: duration !== null, duration: duration ?? 0 });
    })();
  });

  const handleOpenProject = (id: string) => {
    if (id === projectId && editorOpen) { setShowHome(false); return; }
    void runProjectAction(async () => {
      const saved = await readLibraryProject(id);
      if (!saved) throw new Error('Project not found.');
      await persistCurrentProject();
      await applyProject(saved);
      editorOpenRef.current = true;
      setEditorOpen(true);
      setShowHome(false);
      await saveLibraryProject(saved);
      savedSnapshot.current = undefined;
    });
  };

  const handleRenameProject = (id: string, name: string) => {
    if (id === projectId && editorOpen) { setConfig((prev) => ({ ...prev, songTitle: name })); return; }
    void runProjectAction(async () => {
      await renameLibraryProject(id, name);
      setProjectList(await listLibraryProjects());
      setProjectStatus(`Renamed to “${name}”.`);
    });
  };

  const handleDuplicateProject = (id: string, open: boolean) => runProjectAction(async () => {
    if (id === projectId && editorOpen) await persistCurrentProject();
    const copyId = await duplicateLibraryProject(id);
    if (open) {
      const copy = await readLibraryProject(copyId);
      if (copy) { await applyProject(copy); await saveLibraryProject(copy); savedSnapshot.current = undefined; }
      setProjectStatus('Opened a copy of the project.');
    } else {
      setProjectStatus('Project duplicated.');
    }
    setProjectList(await listLibraryProjects());
  });

  const handleDownloadLibraryProject = (id: string) => {
    if (id === projectId && editorOpen) { void handleDownloadProject(); return; }
    void runProjectAction(async () => {
      const saved = await readLibraryProject(id);
      if (!saved) throw new Error('Project not found.');
      downloadArchive(saved, await exportProjectArchive(saved));
      setProjectStatus('Project downloaded with audio and stems.');
    });
  };

  const handleDeleteProject = (id: string) => runProjectAction(async () => {
    const name = projectList.find((p) => p.id === id)?.name ?? config.songTitle;
    if (id === projectId && editorOpen) {
      // Close the editor first so autosave cannot write the project back.
      editorOpenRef.current = false;
      setEditorOpen(false);
      setShowHome(true);
      setIsPlaying(false);
      engine.pause();
      // The legacy one-project backup would otherwise reopen it on the next start.
      clearProjectFromLocalStorage();
    }
    await saveQueue.current.catch(() => {});
    await deleteLibraryProject(id);
    setProjectList(await listLibraryProjects());
    setProjectStatus(`Deleted “${name}”.`);
  });

  const handleShowProjects = () => runProjectAction(async () => {
    setIsPlaying(false);
    await persistCurrentProject();
    setShowHome(true);
  });

  // Update a specific marker property
  const updateMarker = (id: string, patch: Partial<Marker>) => {
    setMarkers((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  // Delete a marker
  const deleteMarker = (id: string) => {
    setMarkers((prev) => prev.filter((m) => m.id !== id));
    setSelectedMarkerIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  // Update BPM and regenerate unconfirmed beat grid with active time signature
  const handleBpmChange = useCallback(
    (newBpm: number) => {
      const clamped = Math.max(30, Math.min(300, newBpm || 120));
      setBpm(clamped);
      setAnalysisMessage('Tempo changed. Analyze again to update section suggestions.');
      setBeatGrid(
        generateBeatGrid(
          config.songDurationSeconds,
          clamped,
          0,
          timeSignature.beats,
          timeSignature.unit
        )
      );
    },
    [config.songDurationSeconds, timeSignature]
  );

  const handleTimeSignatureChange = useCallback(
    (beats: number, unit: number) => {
      const safeBeats = Math.max(1, Math.min(16, beats));
      const safeUnit = unit === 8 ? 8 : 4;
      setTimeSignature({ beats: safeBeats, unit: safeUnit });
      setAnalysisMessage('Meter changed. Analyze again to update section suggestions.');
      setBeatGrid(
        generateBeatGrid(
          config.songDurationSeconds,
          bpm,
          0,
          safeBeats,
          safeUnit
        )
      );
    },
    [config.songDurationSeconds, bpm]
  );

  const handleTapTempo = useCallback(() => {
    const res = tapTrackerRef.current.tap();
    setTapFeedback({ count: res.tapCount, active: true });
    window.setTimeout(() => {
      setTapFeedback((prev) => ({ ...prev, active: false }));
    }, 200);
    if (res.bpm !== null) {
      handleBpmChange(res.bpm);
    }
  }, [handleBpmChange]);

  const handleExportUsbZip = useCallback(async () => {
    if (!exportBundle) return;
    try {
      setIsExportingZip(true);
      const zipBlob = await buildGrandMa3UsbZip(compiledShow, config, {
        includeCueAppearances,
        baseAppearancePoolId,
        includeMarkerTrack,
        includeTimecode,
        sections: songSections,
      });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      const cleanTitle = config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `${cleanTitle}_MA3_USB_Structure.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export USB ZIP:', err);
      alert('Failed to generate grandMA3 USB structure ZIP');
    } finally {
      setIsExportingZip(false);
    }
  }, [
    exportBundle,
    compiledShow,
    config,
    includeCueAppearances,
    baseAppearancePoolId,
    includeMarkerTrack,
    includeTimecode,
  ]);

  const handleDownloadLtcWav = useCallback(() => {
    try {
      setIsGeneratingLtc(true);
      const wavBlob = generateLtcAudioWav(
        config.songDurationSeconds,
        config.frameRate,
        config.timecodeOffsetSeconds
      );
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a');
      a.href = url;
      const cleanTitle = config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `${cleanTitle}_LTC_${config.frameRate}fps.wav`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to generate LTC Audio WAV:', err);
      alert('Failed to generate SMPTE LTC Audio WAV');
    } finally {
      setIsGeneratingLtc(false);
    }
  }, [
    config.songDurationSeconds,
    config.frameRate,
    config.timecodeOffsetSeconds,
    config.songTitle,
  ]);

  // Download helper
  const downloadFile = (content: string, filename: string, mime = 'application/xml') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyToClipboard = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedType(label);
    setTimeout(() => setCopiedType(null), 2000);
  };

  // Sorted markers for display in the editor table
  const sortedMarkers = useMemo(() => {
    return [...markers].sort((a, b) => {
      if (a.timestampSeconds !== b.timestampSeconds) {
        return a.timestampSeconds - b.timestampSeconds;
      }
      return a.id.localeCompare(b.id);
    });
  }, [markers]);


  function makeProjectSnapshot(project: CueForgeProjectData): ProjectSnapshot {
    return { id: crypto.randomUUID(), updatedAt: new Date().toISOString(), project,
      stems: [], candidates: [], reviewedIds: [], audioName: 'No audio attached', sensitivity: 0.5, analysisMode: 'structure',
      options: { includeCueAppearances: true, baseAppearancePoolId: 101, includeMarkerTrack: true, includeTimecode: true } };
  }

  async function applyProject(snapshot: ProjectSnapshot, cancelled = () => false) {
    // Decode first: an invalid project must not partially replace the current one.
    const restoredStems = await Promise.all(snapshot.stems.map(unpackStem));
    let restoredDetail: WaveformDetail | undefined;
    let restoredBuffer: AudioBuffer | null = null;
    if (snapshot.audio) {
      const context = new AudioContext();
      try {
        restoredBuffer = await context.decodeAudioData(await snapshot.audio.arrayBuffer());
        restoredDetail = detailFromBuffer(restoredBuffer);
      }
      finally { await context.close(); }
    }
    if (cancelled()) return;
    setMasterDetail(restoredDetail);
    projectEpoch.current++;
    songAnalysisRef.current = null;
    appliedAnalysisRef.current = null;
    sectionNamesRef.current.clear();
    trimUndoRef.current = null;
    setCanUndoTrim(false);
    setTrimMessage('');
    songChartRef.current = snapshot.songChart ?? null;
    setSongChart(snapshot.songChart ?? null);
    setSongSections(snapshot.sections ?? sectionsFromCues(snapshot.project.markers, snapshot.project.config.songDurationSeconds));
    setAnalysisRun(null);
    cancelCountIn();
    setIsPlaying(false);
    engine.pause();
    if (compositeTimerRef.current) window.clearTimeout(compositeTimerRef.current);
    compositeGenerationRef.current++;
    setMasterBuffer(restoredBuffer);
    setPlayStems(restoredStems.some((stem) => stem.audioBuffer));
    playbackBlob.current = snapshot.audio;
    stopPreview.current?.();
    setTrimOpen(false);
    setProjectId(snapshot.id);
    setConfig(snapshot.project.config);
    setSmpteOffsetInput(formatSecondsToSmpte(snapshot.project.config.timecodeOffsetSeconds, snapshot.project.config.frameRate));
    setHistory(cueHistory(snapshot.project.markers));
    setLastDeleted(null);
    setBeatGrid(snapshot.project.beatGrid);
    setBpm(snapshot.project.bpm);
    setTimeSignature(snapshot.project.timeSignature ?? { beats: 4, unit: 4 });
    setWaveformPeaks(snapshot.project.waveformPeaks ?? []);
    // Older projects stored bright stem colours; use the current muted palette.
    setStems(restoredStems.map((stem) => ({ ...stem, color: STEM_COLORS[stem.stemType] ?? stem.color })));
    setStagedCandidates(snapshot.analysisMode === 'accents' ? [] : snapshot.candidates);
    reviewedCandidateIds.current = new Set(snapshot.reviewedIds);
    setAnalysisSensitivity(Math.round(snapshot.sensitivity * 4) / 4);
    setAnalysisMessage('');
    setSelectedMarkerIds(new Set());
    setMetronomeEnabled(false);
    setCountInMode('off');
    engine.seek(0); playheadStore.set(0);
    setViewport(computeZoomedViewport(snapshot.project.config.songDurationSeconds, 1, 0));
    setIncludeCueAppearances(snapshot.options.includeCueAppearances);
    setBaseAppearancePoolId(snapshot.options.baseAppearancePoolId);
    setIncludeMarkerTrack(snapshot.options.includeMarkerTrack);
    setIncludeTimecode(snapshot.options.includeTimecode !== false);
    setAudioFileName(snapshot.audioName);
    setActiveTab('markers');
    setProjectStatus(snapshot.audio ? 'Project opened with audio.' : 'Project opened · no audio attached.');
  }

  const snapshot = useMemo<ProjectSnapshot>(() => ({ id: projectId, updatedAt: new Date().toISOString(),
    project: { config, markers, beatGrid, bpm, timeSignature, waveformPeaks },
    stems: stems.map(packStem), candidates: stagedCandidates, reviewedIds: [...reviewedCandidateIds.current],
    audio: playbackBlob.current, audioName: audioFileName, sensitivity: analysisSensitivity, analysisMode,
    options: { includeCueAppearances, baseAppearancePoolId, includeMarkerTrack, includeTimecode },
    sections: songSections,
    ...(songChart ? { songChart } : {}),
  }), [projectId, config, markers, beatGrid, bpm, timeSignature, waveformPeaks, stems, stagedCandidates, songChart, songSections,
    audioFileName, analysisSensitivity, analysisMode, includeCueAppearances, baseAppearancePoolId, includeMarkerTrack, includeTimecode]);
  latestProject.current = snapshot;
  const savedSnapshot = useRef<ProjectSnapshot>();
  const editorOpenRef = useRef(editorOpen);
  editorOpenRef.current = editorOpen;

  // Agents (the CueForge MCP server, via the local server) work on this project through the same
  // actions as the UI. Rebuilt every render, so each command sees the latest state.
  const [agentAction, setAgentAction] = useState<{ project: string; text: string }>();
  useEffect(() => {
    if (!agentAction) return;
    const timer = window.setTimeout(() => setAgentAction(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [agentAction]);
  const agentHost = useRef<AgentHost>();
  const agentBridge = useRef<ReturnType<typeof startAgentBridge>>();
  agentHost.current = {
    state: () => ({
      project: { id: projectId, name: config.songTitle },
      audioFileName,
      durationSeconds: config.songDurationSeconds,
      bpm,
      timeSignature,
      markers,
      beatGrid,
      sections: songSections,
      suggestions: analysisMode === 'structure' ? stagedCandidates : [],
      config,
      playheadSeconds: currentPlayhead(),
      isPlaying,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      undoSteps: history.past.length,
      redoSteps: history.future.length,
      mix: masterBuffer,
      tracks: stems.map((stem) => ({
        id: stem.id, name: stem.name, type: stem.stemType, muted: stem.muted, solo: stem.solo, volume: stem.volume,
        suggestions: stagedCandidates.filter((c) => c.sourceStemId === stem.id).length, audio: stem.audioBuffer ?? null,
      })),
      analysis: appliedAnalysisRef.current ?? songAnalysisRef.current,
    }),
    setMarkers: (update) => setMarkers(update),
    deleteMarkers,
    acceptSuggestions: (ids) => ids.forEach(confirmSuggestion),
    dismissSuggestions: (ids) => removeCandidates(new Set(ids), 'dismissed'),
    renameSection,
    setBpm: handleBpmChange,
    setTimeSignature: handleTimeSignatureChange,
    setConfig: (patch, timecodeStart) => {
      setConfig((prev) => ({ ...prev, ...patch }));
      if (timecodeStart !== undefined || patch.frameRate !== undefined) {
        setSmpteOffsetInput(formatSecondsToSmpte(patch.timecodeOffsetSeconds ?? config.timecodeOffsetSeconds, patch.frameRate ?? config.frameRate));
      }
    },
    play: (from) => {
      if (from !== undefined) seekPlayheadTo(from, true);
      if (!isPlaying) handleTogglePlay();
    },
    pause: () => { if (isPlaying) handleTogglePlay(); },
    seek: (seconds) => seekPlayheadTo(seconds, true),
    setTrack: (id, patch) => {
      const stem = stems.find((x) => x.id === id);
      if (!stem) return;
      if (patch.muted !== undefined && patch.muted !== stem.muted) handleToggleStemMute(id);
      if (patch.solo !== undefined && patch.solo !== stem.solo) handleToggleStemSolo(id);
      if (patch.volume !== undefined) handleStemVolumeChange(id, patch.volume);
    },
    saveFile: (name, data) => {
      if (!agentBridge.current) return Promise.reject(new Error('the local server is not reachable'));
      return agentBridge.current.saveFile(name, data);
    },
    stepHistory: (redo) => setHistory((h) => stepCues(h, redo)),
    listProjects: async () => (await listLibraryProjects()).map((p) => ({
      id: p.id, name: p.name, updatedAt: p.updatedAt, cues: p.markerCount, durationSeconds: p.durationSeconds, bpm: p.bpm,
    })),
    openProject: async (id) => handleOpenProject(id),
    notify: (text) => setAgentAction({ project: projectId, text }),
  };
  useEffect(() => {
    if (!localServerEnabled()) return;
    const bridge = startAgentBridge({
      // Same origin when CueForge is served by the launcher; otherwise the launcher's address.
      baseUrl: location.origin === LOCAL_ANALYSIS_URL ? '' : LOCAL_ANALYSIS_URL,
      project: () => (editorOpenRef.current && agentHost.current ? agentHost.current.state().project : null),
      run: (tool, args) => runAgentTool(agentHost.current!, tool, args),
    });
    agentBridge.current = bridge;
    return () => bridge.stop();
  }, []);
  useEffect(() => agentBridge.current?.refresh(), [projectId, editorOpen, config.songTitle]);

  async function persistCurrentProject(value = latestProject.current!) {
    if (!editorOpenRef.current) return;
    const operation = saveQueue.current.catch(() => {}).then(() => saveLibraryProject(value));
    saveQueue.current = operation;
    await operation;
    if (latestProject.current === value) {
      savedSnapshot.current = value;
      setProjectStatus('Saved in this browser');
      saveProjectToLocalStorage(value.project);
    }
    setProjectList(await listLibraryProjects());
  }

  async function runProjectAction(action: () => Promise<void>) {
    if (projectBusy || isAnalyzingStems) return;
    setProjectBusy(true);
    setProjectError('');
    try { await action(); }
    catch (error) { setProjectError('Could not complete: ' + (error instanceof Error ? error.message : String(error))); }
    finally { setProjectBusy(false); }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = await readLibraryProject();
        if (cancelled) return;
        if (saved) await applyProject(saved, () => cancelled);
        if (cancelled) return;
        // The last project opens straight away. With none, the start screen comes first
        // (an older session kept only in localStorage still opens, so it gets saved properly).
        const opened = !!saved || !!initialSavedProject;
        setEditorOpen(opened);
        setShowHome(!opened);
        if (!opened) setProjectStatus('');
        setProjectList(await listLibraryProjects());
        setProjectReady(true);
      } catch {
        if (!cancelled) {
          setProjectStatus('Local storage unavailable. Download your project to keep a copy.');
          setEditorOpen(true);
          setProjectReady(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!projectReady || !editorOpen || projectBusy || savedSnapshot.current === snapshot) return;
    setProjectStatus('Unsaved changes…');
    const timer = window.setTimeout(() => {
      setProjectStatus('Saving…');
      void persistCurrentProject(snapshot).catch(() => setProjectError('Not saved: browser storage unavailable or full. Download a backup.'));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [snapshot, projectReady, projectBusy, editorOpen]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (projectReady && editorOpenRef.current && savedSnapshot.current !== latestProject.current) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [projectReady]);

  // Ctrl+S / Cmd+S saves now. Listened in the capture phase so a field that keeps its keys to
  // itself (a cue being renamed on the timeline) cannot hide it, and the browser's
  // "Save page" never opens. A name or time still being typed is committed first.
  useEffect(() => {
    const handleSaveShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.code !== 'KeyS' && event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (event.repeat || !projectReady || !editorOpenRef.current) return;
      if (event.shiftKey) { void handleDownloadProject(); return; }
      if (projectBusy || isAnalyzingStems) { setProjectStatus('Busy · it saves by itself when this finishes'); return; }
      const field = document.activeElement as HTMLElement | null;
      if (isTextEntryTarget(field as HTMLInputElement | null)) field?.blur();
      void runProjectAction(async () => {
        // Let React apply what the blur committed before taking the project.
        await new Promise((resolve) => window.setTimeout(resolve, 0));
        await persistCurrentProject(latestProject.current!);
        setAgentAction({ project: projectId, text: 'Saved' });
      });
    };
    window.addEventListener('keydown', handleSaveShortcut, true);
    return () => window.removeEventListener('keydown', handleSaveShortcut, true);
  });

  const openProjectFile = (file: File) => runProjectAction(async () => {
    const incoming = file.name.toLowerCase().endsWith('.json')
      ? makeProjectSnapshot(deserializeProjectFromJson(await file.text()))
      : await importProjectArchive(file);
    await switchToProject(incoming);
  });

  /** Shows the cue list and puts the cursor in that cue's name, ready to type. */
  const handleRenameMarker = useCallback((markerId: string) => {
    setActiveTab('markers');
    setFocusedMarkerId(markerId);
    const focusName = (tries: number) => {
      const input = document.querySelector<HTMLInputElement>(`[data-marker-name="${CSS.escape(markerId)}"]`);
      if (input) {
        input.scrollIntoView?.({ block: 'nearest' });
        input.focus();
        input.select();
      } else if (tries > 0) {
        requestAnimationFrame(() => focusName(tries - 1));
      }
    };
    requestAnimationFrame(() => focusName(5));
  }, []);

  const stepSummaries: Record<WorkflowStepId, StepSummary> = {
    import: { state: 'done', hint: stems.length ? `${stems.length} stem${stems.length === 1 ? '' : 's'}` : 'Master audio' },
    analyze: stagedCandidates.length
      ? { state: 'attention', hint: `${stagedCandidates.length} to review` }
      : songSections.length
        ? { state: 'done', hint: `${songSections.length} sections` }
        : { state: 'todo', hint: 'Not run yet' },
    review: markers.length
      ? { state: 'done', hint: `${markers.length} cue${markers.length === 1 ? '' : 's'}` }
      : { state: 'todo', hint: 'No cues yet' },
    export: validationReport.isValid
      ? { state: 'todo', hint: 'Ready' }
      : { state: 'attention', hint: `${validationReport.errors.length} issue${validationReport.errors.length === 1 ? '' : 's'}` },
  };

  const projectMenu = (
    <ProjectMenu
      name={config.songTitle}
      status={projectError || projectStatus}
      busy={projectBusy || isAnalyzingStems}
      onShowProjects={handleShowProjects}
      onNewProject={() => void runProjectAction(async () => { setIsPlaying(false); await persistCurrentProject(); setShowHome(true); setCreateOnHome(true); })}
      onRename={(name) => handleRenameProject(projectId, name)}
      onDuplicate={() => void handleDuplicateProject(projectId, true)}
      onDownload={() => void handleDownloadProject()}
      onDelete={() => void handleDeleteProject(projectId)}
    />
  );

  return (
    <PlayheadContext.Provider value={playheadStore}>
    <div className={`app-shell ${showHome || !editorOpen ? 'home-shell' : 'daw-shell'}`} aria-busy={projectBusy || !projectReady || !!analysisRun}
      style={{ ['--timeline-h' as string]: `${timelineHeight}px` }}>
      {!projectReady && <div className="project-loading" role="status">Opening your workspace…</div>}
      {projectReady && (showHome || !editorOpen) ? (
        <ProjectHome
          key={createOnHome ? 'create' : 'list'}
          startCreating={createOnHome}
          projects={projectList}
          currentId={editorOpen ? projectId : null}
          busy={projectBusy || isAnalyzingStems}
          status={projectError || projectStatus}
          onOpen={handleOpenProject}
          onCreate={(request) => { setCreateOnHome(false); void handleCreateProject(request); }}
          onRename={handleRenameProject}
          onDuplicate={(id) => void handleDuplicateProject(id, false)}
          onDownload={handleDownloadLibraryProject}
          onDelete={(id) => void handleDeleteProject(id)}
          onImport={openProjectFile}
          onOpenDemo={() => void handleOpenDemo()}
          onBack={editorOpen ? () => { setCreateOnHome(false); setShowHome(false); } : undefined}
        />
      ) : projectReady && (<>
      <AppHeader compiledShow={compiledShow} projectMenu={projectMenu} agentAction={agentAction?.project === projectId ? agentAction.text : undefined}>
        <StepBar activeTab={activeTab} setActiveTab={setActiveTab} summaries={stepSummaries} />
      </AppHeader>

      <section className="daw" aria-label="Timeline">
        <DawToolbar
          beatGrid={beatGrid}
          bpm={bpm}
          config={config}
          hasBeatGrid={beatGrid.length > 1}
          isPlaying={isPlaying || !!countInState?.active}
          metronomeEnabled={metronomeEnabled}
          onShortcuts={() => setShortcutsOpen(true)}
          onToggleTrim={() => setTrimOpen(v => !v)}
          trimOpen={trimOpen}
          canTrim={Boolean(masterBuffer || stems.some(s=>s.audioBuffer))}
          onAddCue={() => addManualMarkerAtPlayhead()}
          onFit={() => handleZoom(1, 0)}
          onReturn={() => {
            cancelCountIn();
            setIsPlaying(false);
            seekPlayheadTo(0, true);
          }}
          onTogglePlay={handleTogglePlay}
          onZoom={(factor) => handleZoom(factor)}
          setMetronomeEnabled={setMetronomeEnabled}
          setShowGrid={setShowBeatGridOverlay}
          setSnapMode={setSnapMode}
          showGrid={showBeatGridOverlay}
          snapMode={snapMode}
          timeSignature={timeSignature}
          viewport={viewport}
          timecodeOut={{
            enabled: timecodeOut.settings.enabled,
            state: timecodeOut.status.kind,
            panel: (
              <TimecodeOutPanel
                settings={timecodeOut.settings}
                setSettings={timecodeOut.setSettings}
                status={timecodeOut.status}
                frameRate={config.frameRate}
                offsetLabel={formatSecondsToSmpte(config.timecodeOffsetSeconds, config.frameRate)}
              />
            ),
          }}
          tempoPanel={
            <>
            <TempoBar
              bpm={bpm}
              countInMode={countInMode}
              handleBpmChange={handleBpmChange}
              handleTapTempo={handleTapTempo}
              handleTimeSignatureChange={handleTimeSignatureChange}
              metronomeEnabled={metronomeEnabled}
              metronomeRef={metronomeRef}
              metronomeVolume={metronomeVolume}
              setCountInMode={setCountInMode}
              setMetronomeEnabled={setMetronomeEnabled}
              setMetronomeVolume={setMetronomeVolume}
              tapFeedback={tapFeedback}
              timeSignature={timeSignature}
            />
            <label className="visual-sync" title="If the playhead and the cue highlights look early or late against what you hear (Bluetooth, a TV, a slow screen), move this until they match. Positive shows them earlier.">
              Visual sync
              <input type="number" step={5} min={-500} max={500} value={visualSyncMs}
                onChange={(e) => setVisualSyncMs(Math.max(-500, Math.min(500, Math.round(Number(e.target.value) || 0))))} />
              ms
            </label>
            </>
          }
        />
        {trimOpen && <TrimPanel key={projectId} duration={config.songDurationSeconds}
          editor={trimEditor} hasAudio={hasTrimAudio}
          playhead={currentPlayhead} onTrim={trimSong} canUndo={canUndoTrim} onUndo={undoTrim} message={trimMessage}/>}
        <DawTimeline
          trim={trimOpen && hasTrimAudio ? trimEditor.handles : undefined}
          audioFileName={audioFileName}
          beatGrid={beatGrid}
          beginScrub={beginScrub}
          cancelCountIn={cancelCountIn}
          compiledByMarkerId={compiledByMarkerId}
          config={config}
          countInMode={countInMode}
          countInState={countInState}
          draggingMarkerState={draggingMarkerState}
          dragPointerRef={dragPointerRef}
          endScrub={endScrub}
          focusedMarkerId={focusedMarkerId}
          handleStemUpload={handleStemUpload}
          handleStemVolumeChange={handleStemVolumeChange}
          handleToggleStemMute={handleToggleStemMute}
          handleToggleStemSolo={handleToggleStemSolo}
          isAnalyzingStems={isAnalyzingStems}
          markers={markers}
          masterDetail={masterDetail}
          onRenameMarker={handleRenameMarker}
          onDeleteMarker={deleteMarker}
          onAddCueAt={(seconds) => { seekPlayheadTo(seconds); addManualMarkerAtPlayhead('Structure'); }}
          clipSize={clipSize}
          onCopyCue={(id) => copyCueSelection(selectedMarkerIds.has(id) ? new Set(selectedMarkerIds) : new Set([id]))}
          onDuplicateCue={(id) => duplicateCues(selectedMarkerIds.has(id) ? new Set(selectedMarkerIds) : new Set([id]))}
          onPasteAt={(seconds) => pasteCueClip(seconds)}
          onSelectMarker={setFocusedMarkerId}
          onSelectCue={(id, mode) => {
            setSelectedMarkerIds((prev) => selectionAfterClick(markers, prev, focusedMarkerIdRef.current, id, mode));
            // Shift+click keeps the anchor, so the next Shift+click measures from the same cue.
            if (mode === 'only' || mode === 'toggle') setFocusedMarkerId(id);
          }}
          onSelectRange={(from, to, add) => setSelectedMarkerIds((prev) => selectionInRange(markers, from, to, add ? prev : undefined))}
          onHandPan={(active) => { handPanningRef.current = active; if (active) followAnimationRef.current = null; }}
          onMoveMarkers={(moves, gesture) => {
            const at = new Map(moves.map((mv) => [mv.id, mv.timestampSeconds]));
            setMarkers((prev) => prev.map((m) => (at.has(m.id) ? { ...m, timestampSeconds: at.get(m.id)! } : m)), gesture);
          }}
          cueColor={cueColor}
          onRenameStem={(id, name) => setStems((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)))}
          selectedMarkerIds={selectedMarkerIds}
          onToggleSelect={toggleMarkerSelection}
          onDeleteSelected={handleBulkDelete}
          onClearSelection={() => setSelectedMarkerIds(new Set())}
          lastDeletedCount={lastDeleted?.length ?? 0}
          onUndoDelete={undoDelete}
          sectionCount={songSections.filter((section) => section.label !== 'Silence').length}
          seekPlayheadTo={seekPlayheadTo}
          setDraggingMarkerState={setDraggingMarkerState}
          setViewport={setViewport}
          showBeatGridOverlay={showBeatGridOverlay}
          snapMode={snapMode}
          stems={stems}
          suggestionCount={analysisMode === 'structure' ? stagedCandidates.length : 0}
          suppressNextWaveformClickRef={suppressNextWaveformClickRef}
          timeSignature={timeSignature}
          updateMarker={updateMarker}
          viewport={viewport}
          waveformContainerRef={waveformContainerRef}
          waveformPeaks={waveformPeaks}
          suggestionLayer={
            <SuggestionLayer
              sections={songSections}
              suggestions={analysisMode === 'structure' ? stagedCandidates : []}
              viewport={viewport}
              onConfirm={confirmSuggestion}
              onDismiss={(id) => removeCandidates(new Set([id]), 'dismissed')}
              onSeek={(t) => seekPlayheadTo(t)}
              onRename={renameSection}
              onSelectCues={(start, end) => setSelectedMarkerIds(markersBetween(start, end))}
              onDeleteCues={(start, end) => deleteMarkers(markersBetween(start, end))}
              onRemoveSection={removeSection}
              onMoveBoundary={moveSectionBoundary}
              snapTime={snapSectionTime}
              onClearSections={() => { sectionNamesRef.current.clear(); setSongSections([]); }}
            />
          }
        />
      </section>

      <PanelSplitter height={timelineHeight} onChange={setTimelineHeight} />

      <main className="daw-panel" aria-label="Step details">
          <StepViewTabs
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            counts={{ markers: markers.length }}
          />

          {/* TAB 1: MARKER & CUE EDITOR */}
          {activeTab === 'markers' && (
            <MarkersTab
              playing={isPlaying}
              clipSize={clipSize}
              onCopyCue={(id) => copyCueSelection(selectedMarkerIds.has(id) ? new Set(selectedMarkerIds) : new Set([id]))}
              onDuplicateCue={(id) => duplicateCues(selectedMarkerIds.has(id) ? new Set(selectedMarkerIds) : new Set([id]))}
              onPasteAtPlayhead={() => pasteCueClip(currentPlayhead())}
              sections={songSections}
              addManualMarkerAtPlayhead={addManualMarkerAtPlayhead}
              bulkCustomDelay={bulkCustomDelay}
              bulkCustomFade={bulkCustomFade}
              compiledByMarkerId={compiledByMarkerId}
              config={config}
              deleteMarker={deleteMarker}
              handleBulkCategory={handleBulkCategory}
              handleBulkDelay={handleBulkDelay}
              handleBulkTrigger={handleBulkTrigger}
              handleBulkDelete={handleBulkDelete}
              handleBulkExportEnabled={handleBulkExportEnabled}
              handleBulkFade={handleBulkFade}
              handleBulkNudge={handleBulkNudge}
              handleClearMarkerSelection={handleClearMarkerSelection}
              handleInvertMarkerSelection={handleInvertMarkerSelection}
              handleSelectAllMarkers={handleSelectAllMarkers}
              handleSelectByCategory={handleSelectByCategory}
              markers={markers}
              seekPlayheadTo={seekPlayheadTo}
              selectedMarkerIds={selectedMarkerIds}
              setBulkCustomDelay={setBulkCustomDelay}
              setBulkCustomFade={setBulkCustomFade}
              setShowMarkerDetails={setShowMarkerDetails}
              showMarkerDetails={showMarkerDetails}
              sortedMarkers={sortedMarkers}
              toggleMarkerSelection={toggleMarkerSelection}
              updateMarker={updateMarker}
              focusedMarkerId={focusedMarkerId}
              onFocusMarker={setFocusedMarkerId}
            />
          )}

          {/* TAB: MULTI-STEM TRACKS & MIXER */}
          {activeTab === 'stems' && (
            <MixerTab
              handleAudioUpload={handleAudioUpload}
              handleDawFileImport={handleDawFileImport}
              songChart={songChart}
              onSongChart={(file) => void loadSongChart(file)}
              onTrimOpen={() => setTrimOpen(true)}
              canTrim={Boolean(masterBuffer || stems.some(s=>s.audioBuffer))}
              config={config}
              handleRemoveStem={handleRemoveStem}
              handleStemTypeChange={handleStemTypeChange}
              handleStemUpload={handleStemUpload}
              handleStemVolumeChange={handleStemVolumeChange}
              handleToggleStemMute={handleToggleStemMute}
              handleToggleStemSolo={handleToggleStemSolo}
              isAnalyzingStems={isAnalyzingStems}
              seekPlayheadTo={seekPlayheadTo}
              setActiveTab={setActiveTab}
              setStems={setStems}
              stagedCandidates={stagedCandidates}
              stems={stems}
            />
          )}

          {/* TAB 1.5: MULTI-BAND TRANSIENT CANDIDATE SHELF */}
          {activeTab === 'candidate-shelf' && (
            <AnalysisTab
              key={projectId}
              mixTracks={() => engine.previewTracks}
              playing={isPlaying || !!countInState?.active}
              followPreview={(stop) => {
                const saved = playheadStore.get();
                stopPreview.current = stop;
                return (seconds) => {
                  if (stopPreview.current !== stop) return;
                  if (seconds === null) stopPreview.current = null;
                  const position = seconds ?? saved;
                  playheadStore.set(position);
                  const current = viewportRef.current;
                  if (current.zoomFactor > 1 && (position < current.startSeconds || position > current.startSeconds + current.visibleDurationSeconds)) {
                    setViewport(panViewport(current,position-current.startSeconds-current.visibleDurationSeconds/2,config.songDurationSeconds));
                  }
                };
              }}
              previewContext={() => {
                if (isPlaying || countInState?.active) handleTogglePlay();
                return engine.ensureContext();
              }}
              sections={songSections}
              sectionCues={markers.filter(isSectionCue)}
              songChart={songChart}
              onSongChart={(file) => void loadSongChart(file)}
              onEditChart={(chart) => applySongChart(chart)}
              analysisMessage={analysisMessage}
              analysisSensitivity={analysisSensitivity}
              bpm={bpm}
              handleReanalyzeStems={handleReanalyzeStems}
              isAnalyzingStems={isAnalyzingStems}
              playbackBlob={playbackBlob}
              removeCandidates={removeCandidates}
              seekPlayheadTo={seekPlayheadTo}
              setActiveTab={setActiveTab}
              setAnalysisSensitivity={changeDetail}
              setMarkers={setMarkers}
              stagedCandidates={stagedCandidates}
              stems={stems}
              timeSignature={timeSignature}
            />
          )}

          {/* TAB 2: SEQUENCE & TIMECODE SYNCHRONIZED PREVIEW */}


          {/* TAB 3: EXPORT VALIDATION & MA3 2.5.X MACRO GENERATOR */}
          {activeTab === 'validation-export' && (
            <ExportTab
              config={config}
              copiedType={copiedType}
              copyToClipboard={copyToClipboard}
              downloadFile={downloadFile}
              exportBundle={exportBundle}
              handleDownloadLtcWav={handleDownloadLtcWav}
              handleExportUsbZip={handleExportUsbZip}
              isExportingZip={isExportingZip}
              isGeneratingLtc={isGeneratingLtc}
              validationReport={validationReport}
              cueCount={compiledShow.cues.length}
              includeCueAppearances={includeCueAppearances}
              setIncludeCueAppearances={setIncludeCueAppearances}
              includeTimecode={includeTimecode}
              setIncludeTimecode={setIncludeTimecode}
              settings={
                <ShowSettingsPanel
                  baseAppearancePoolId={baseAppearancePoolId}
                  config={config}
                  includeCueAppearances={includeCueAppearances}
                  includeMarkerTrack={includeMarkerTrack}
                  includeTimecode={includeTimecode}
                  setBaseAppearancePoolId={setBaseAppearancePoolId}
                  setConfig={setConfig}
                  setIncludeMarkerTrack={setIncludeMarkerTrack}
                  setSmpteOffsetInput={setSmpteOffsetInput}
                  smpteOffsetInput={smpteOffsetInput}
                />
              }
            />
          )}

      </main>
      </>)}
      {shortcutsOpen && <ShortcutsPanel onClose={() => setShortcutsOpen(false)} />}
      {analysisRun && <AnalysisProgressOverlay run={analysisRun} onCancel={handleCancelAnalysis} />}
    </div>
    </PlayheadContext.Provider>
  );
}
