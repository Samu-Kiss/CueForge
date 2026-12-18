import { tintFor } from '../../core/trackColors';
import { momentLoop, sourceFor } from '../../core/playback/momentLoop';
import { Fragment, useEffect, useRef, useState, type MutableRefObject, type Dispatch, type SetStateAction } from 'react';
import { CheckCircle2, FileText, Pencil, Repeat2, Square, Sparkles, Trash2, X } from 'lucide-react';
import { ChartEditor } from '../chart/ChartEditor';
import { ContextMenu, type ContextMenuState } from '../common/ContextMenu';
import { Marker } from '../../types/cueforge';
import { sectionAt, sectionColor, type SongSection } from '../../core/sectionColors';
import { AudioStem } from '../../core/stemManager';
import { cueNameFromSuggestion, promoteCandidateToMarker, TransientCandidate } from '../../core/multiBandAnalysis';
import { TimeSignature } from '../../core/metronome';
import type { ActiveTab } from '../activeTab';
import { MODEL_ATTRIBUTION } from '../../core/ml/musicAnalysis';
import type { ParsedChart } from '../../core/chart/chartParser';

export interface AnalysisTabProps {
  /** Optional chord chart (Planning Center PDF) that helps name the sections. */
  songChart?: ParsedChart | null;
  onSongChart?: (file: File | null) => void;
  /** Use a chart corrected by hand. */
  onEditChart?: (chart: ParsedChart) => void;
  mixTracks?: () => readonly import('../../core/playback/PlaybackEngine').EngineTrack[];
  playing?: boolean;
  followPreview?: (stop:()=>void) => (seconds:number|null)=>void;
  previewContext?: () => AudioContext | null;
  sections: SongSection[];
  sectionCues?: Marker[];
  analysisMessage: string;
  analysisSensitivity: number;
  bpm: number;
  handleReanalyzeStems: () => Promise<void>;
  isAnalyzingStems: boolean;
  playbackBlob: MutableRefObject<Blob | undefined>;
  removeCandidates: (ids: Set<string>, verdict?: 'accepted' | 'dismissed') => void;
  seekPlayheadTo: (targetSeconds: number, ensureVisible?: boolean) => void;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setAnalysisSensitivity: Dispatch<SetStateAction<number>>;
  setMarkers: Dispatch<SetStateAction<Marker[]>>;
  stagedCandidates: TransientCandidate[];
  stems: AudioStem[];
  timeSignature: TimeSignature;
}


function stamp(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return Math.floor(ms / 60000) + ':' + ((ms % 60000) / 1000).toFixed(3).padStart(6,'0');
}

export function AnalysisTab({
  mixTracks, playing, followPreview, previewContext, sections, sectionCues = [], songChart, onSongChart, onEditChart, analysisMessage, analysisSensitivity, bpm,
  handleReanalyzeStems, isAnalyzingStems, playbackBlob, removeCandidates, seekPlayheadTo,
  setActiveTab, setAnalysisSensitivity, setMarkers, stagedCandidates, stems, timeSignature,
}: AnalysisTabProps) {
  const [editingChart, setEditingChart] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  const level = Math.round(analysisSensitivity * 4) + 1;
  const levels = ['Essentials', 'Transitions', 'Musical moments', 'Phrases and fills', 'Timecode'];
  const form = sections.filter(s => s.label !== 'Silence');
  const cueDetail = (s: SongSection) => {
    const label = sectionCues.find(m => Math.abs(m.timestampSeconds-s.start)<0.1)?.label;
    return label?.startsWith(s.label) ? label.slice(s.label.length).replace(/^[^a-zA-Z0-9]+/, '') : '';
  };
  const selected = form.find(s => s.start === focus);
  const inside = (s: SongSection) => stagedCandidates.filter(c => c.timestampSeconds >= s.start && c.timestampSeconds < s.end);
  const shown = selected ? inside(selected) : stagedCandidates;
  const structureScroll = useRef<HTMLDivElement>(null);
  const [chartOpen,setChartOpen] = useState(false);
  const [useSource,setUseSource] = useState(false);
  const stopAudio = useRef<(() => void) | null>(null);
  const [loop, setLoop] = useState<{ id:string; solo:boolean } | null>(null);
  const [audioError,setAudioError] = useState(false);
  const [momentMenu, setMomentMenu] = useState<ContextMenuState | null>(null);
  function stop() {
    stopAudio.current?.();
    stopAudio.current = null;
    setLoop(null);
  }
  function listen(c: TransientCandidate, buffer?: AudioBuffer) {
    let follow: ReturnType<NonNullable<AnalysisTabProps['followPreview']>> | undefined;
    stop();
    setAudioError(false);
    const solo = !!buffer;
    if (loop?.id === c.id && loop.solo === solo) return;
    try {
      const ctx = previewContext?.();
      if (!ctx) throw new Error('Audio unavailable');
      follow = followPreview?.(stop);
      const endAudio = momentLoop(ctx,buffer ? [{id:c.id, buffer, gain:1}] : mixTracks?.() ?? [],c.timestampSeconds,bpm,timeSignature.beats,follow);
      stopAudio.current = () => { endAudio(); follow?.(null); };
      setLoop({id:c.id,solo});
    } catch { follow?.(null); setAudioError(true); }
  }
  useEffect(()=>()=>{ stopAudio.current?.(); },[]);
  useEffect(()=>{
    if (loop && (playing || isAnalyzingStems || !shown.some(c=>c.id===loop.id))) stop();
  },[loop,playing,isAnalyzingStems,shown]);
  useEffect(()=>{
    if (!loop) return;
    const escape = (e:KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); stop(); }
    };
    window.addEventListener('keydown', escape, true);
    return ()=>window.removeEventListener('keydown',escape,true);
  },[loop]);
  function accept(items: TransientCandidate[]) {
    setMarkers(prev => [...prev, ...items.map(c => promoteCandidateToMarker(c))]);
    removeCandidates(new Set(items.map(c => c.id)), 'accepted');
  }
  return (
    <section className="analysis-desk" aria-label="Analyze the song">
      <div className="analysis-strip">
        <label className="analyze-sensitivity">
          Detail level
          <input type="range" disabled={isAnalyzingStems} min={1} max={5} step={1} value={level}
            aria-valuetext={level + ' / 5 ' + levels[level-1]}
            onChange={e => setAnalysisSensitivity((Number(e.target.value)-1)/4)} />
          <strong>{level} / 5</strong>
          <span>{levels[level-1]}</span>
        </label>
        <button type="button" className="btn btn-primary btn-sm"
          disabled={isAnalyzingStems || (!stems.length && !playbackBlob.current)}
          onClick={() => void handleReanalyzeStems()}>
          <Sparkles size={14}/>{isAnalyzingStems ? 'Analyzing...' : sections.length || stagedCandidates.length ? 'Analyze again' : 'Analyze song'}
        </button>
        <span className="desk-tempo">{bpm} BPM &nbsp; {timeSignature.beats}/{timeSignature.unit} &nbsp; {stems.length ? stems.length+' stems' : 'Mix'}</span>
        <details className="desk-info">
          <summary>Analysis info</summary>
          <div>{MODEL_ATTRIBUTION}</div>
        </details>
      </div>
      {analysisMessage && <div className="desk-status" role="status">{analysisMessage}</div>}
      {audioError && <p role="alert">No audio available here. Check the track mute and solo settings.</p>}
      <div className="desk-columns" data-edit-chart={chartOpen && editingChart}>
        <aside aria-label="Song structure">
          <div className="desk-heading"><strong>Structure</strong>
            {onSongChart && <button className="btn btn-sm" title={songChart?.title ?? 'Add song chart'} aria-expanded={chartOpen} aria-controls="structure-chart" onClick={()=>{ if (structureScroll.current) structureScroll.current.scrollTop=0; setChartOpen(!chartOpen); setEditingChart(false); }}>
              <FileText size={13}/>{chartOpen ? 'Hide chart' : songChart ? 'Chart' : 'Add chart'}
            </button>}
            <button className="btn btn-sm" aria-pressed={!selected} onClick={()=>setFocus(null)}>All sections</button>
          </div>
          <div className="desk-scroll" ref={structureScroll}>
            {chartOpen && onSongChart && <section id="structure-chart" aria-label="Song chart">
              <div className="analyze-chart" aria-label="Song chart">
          {songChart ? (
            <>
              <FileText size={14} aria-hidden />
              <span className="analyze-chart-title">
                {songChart.title ?? 'Chart'}
                {songChart.key || songChart.bpm ? <span className="mono"> · {[songChart.key, songChart.bpm && `${songChart.bpm} BPM`, songChart.beatsPerBar && `${songChart.beatsPerBar}/4`].filter(Boolean).join(' · ')}</span> : null}
              </span>
              <ol className="analyze-chart-form" aria-label="Song form from the chart">
                {songChart.sections.map((section, i) => (
                  <li key={i} title={section.name}>{section.label}{section.repeats > 1 ? ` ×${section.repeats}` : ''}</li>
                ))}
              </ol>
              {onEditChart && !editingChart && (
                <button type="button" className="btn btn-sm" onClick={() => setEditingChart(true)} title="Fix what CueForge read from the PDF: names, order, repeats, bars, key changes">
                  <Pencil size={13} /> Correct chart
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => { setEditingChart(false); onSongChart(null); }} aria-label="Remove the chart">
                <X size={13} /> Remove
              </button>
              {editingChart && onEditChart && (
                <ChartEditor chart={songChart} onCancel={() => setEditingChart(false)}
                  onApply={(chart) => { setEditingChart(false); onEditChart(chart); }} />
              )}
            </>
          ) : (
            <label className="btn btn-sm analyze-chart-add" title="Optional. Section names and repeats from a Planning Center PDF chart help name what the audio shows; the audio still decides where sections start.">
              <FileText size={13} aria-hidden /> Add chart (PDF, optional)
              <input type="file" accept="application/pdf,.pdf" className="visually-hidden"
                onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onSongChart(file); }} />
            </label>
          )}
        </div>
            </section>}
            {!form.length && <p>Analyze the song to see its sections.</p>}
            {form.map(s => (
              <button key={s.start} className="desk-section" aria-pressed={selected===s}
                onClick={()=>{ stop(); setFocus(s.start); seekPlayheadTo(s.start,true); }}>
                <i style={{background:sectionColor(s.label)}}/>
                <span>{s.label}{cueDetail(s) && <small className="desk-cue-detail">{cueDetail(s)}</small>}</span><time>{stamp(s.start).slice(0,-4)}</time>
                <small>{inside(s).length}</small>
              </button>
            ))}
          </div>
        </aside>
        <section aria-label="Suggested cues">
          <div className="desk-heading">
            <strong>{selected?.label ?? 'Suggestions'} <small>{shown.length}</small></strong>
            {stems.some(s=>s.audioBuffer) && <label className="desk-listen-mode">Listen
              <select value={useSource ? 'source':'mix'} onChange={e=>{
                const solo = e.target.value==='source';
                setUseSource(solo);
                const current = shown.find(c=>c.id===loop?.id);
                if (current) {
                  const buffer = solo ? sourceFor(current,stems).buffer : undefined;
                  if (!!buffer !== loop?.solo) listen(current,buffer);
                }
              }}>
                <option value="mix">Mix</option>
                <option value="source">Source</option>
              </select>
            </label>}
            <button className="btn btn-sm" disabled={!shown.length || isAnalyzingStems}
              onClick={()=>{accept(shown); setActiveTab('markers');}}>
              <CheckCircle2 size={13}/> Accept shown ({shown.length})
            </button>
          </div>
          <div className="desk-scroll">
            {!shown.length && <p>{selected ? 'No pending suggestions here.' : 'No suggestions waiting.'}</p>}
            {shown.map((c,index) => {
              const label = cueNameFromSuggestion(c.suggestedLabel, c.suggestedCategory !== 'Structure');
              const section = sectionAt(form,c.timestampSeconds);
              const group = !selected && form.length > 0 && (!index || sectionAt(form,shown[index-1].timestampSeconds)!==section);
              const source = sourceFor(c,stems);
              const active = loop?.id===c.id;
              const buffer = useSource ? source.buffer : undefined;
              const target = buffer ? source.name : 'mix';
              return <Fragment key={c.id}>
              {group && <div className="desk-group" style={{borderLeftColor:sectionColor(section?.label ?? 'Silence')}}>
                {section?.label ?? 'Between sections'}
                {section && <time>{stamp(section.start).slice(0,-4)} - {stamp(section.end).slice(0,-4)}</time>}
              </div>}
              {/* The whole row jumps to the moment; its own buttons keep their action. The time button stays the keyboard route. */}
              <div className="desk-moment" data-playing={active} title="Jump to moment"
                onClick={(e)=>{
                  if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label')) return;
                  if (window.getSelection()?.toString()) return;
                  stop(); seekPlayheadTo(c.timestampSeconds,true);
                }}
                onContextMenu={(e)=>{
                  e.preventDefault();
                  setMomentMenu({ x:e.clientX, y:e.clientY, title:label, items:[
                    { label:'Jump here', onSelect:()=>{ stop(); seekPlayheadTo(c.timestampSeconds,true); } },
                    { label:active ? 'Stop loop' : 'Loop preview', disabled:!mixTracks || !previewContext || isAnalyzingStems, onSelect:()=>active ? stop() : listen(c,buffer) },
                    { label:'Accept as cue', disabled:isAnalyzingStems, onSelect:()=>accept([c]) },
                    { label:'Dismiss', danger:true, disabled:isAnalyzingStems, onSelect:()=>removeCandidates(new Set([c.id]),'dismissed') },
                  ]});
                }}>
                <button className="desk-seek" title="Jump to moment" onClick={()=>{stop(); seekPlayheadTo(c.timestampSeconds,true);}}>
                  <time>{stamp(c.timestampSeconds)}</time>
                </button>
                <div className="moment-info">
                  <span className="moment-origin">
                    {source.sources.map(({title,type},i) => {
                      const color = tintFor(type).tint;
                      return <span key={i} className="desk-source" style={{color,backgroundColor:color+'18',borderColor:color+'44'}}>{title}</span>;
                    })}
                  </span>
                  <strong>{label}</strong><small>{c.explanation}</small>
                  {useSource && !buffer && source.name!=='Mix' && <small>Mix preview only</small>}
                </div>
                <button className="btn btn-sm desk-loop" title={active ? 'Stop loop (Esc)' : 'Repeat preview ('+target+')'}
                  aria-label={(active ? 'Stop loop ' : 'Loop preview ')+label} aria-pressed={active}
                  disabled={!mixTracks || !previewContext || isAnalyzingStems}
                  onClick={()=>active ? stop() : listen(c,buffer)}>
                  {active ? <Square size={13}/> : <Repeat2 size={14}/>}
                </button>
                <button className="btn btn-sm" disabled={isAnalyzingStems} onClick={()=>accept([c])} aria-label={'Accept '+label}>
                  <CheckCircle2 size={14}/> Accept
                </button>
                <button className="btn btn-sm" disabled={isAnalyzingStems} title="Dismiss" aria-label={'Dismiss '+label}
                  onClick={()=>removeCandidates(new Set([c.id]),'dismissed')}><Trash2 size={13}/></button>
              </div></Fragment>;
            })}
          </div>
        </section>
      </div>
      {momentMenu && <ContextMenu menu={momentMenu} onClose={()=>setMomentMenu(null)} />}
    </section>
  );
}
