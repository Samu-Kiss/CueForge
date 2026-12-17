import type React from 'react';
import { BrandMark } from '../layout/BrandMark';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, AudioLines, Copy, Download, FileText, FolderOpen, Layers, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import type { ProjectSummary } from '../../core/projectLibrary';

export interface NewProjectRequest {
  name: string;
  audio?: File;
  /** Separated parts (drums, bass, vocals…), loaded and analyzed with the project. */
  stems?: File[];
  /** Chord chart PDF (Planning Center) that names the sections. */
  chart?: File;
}

export interface ProjectHomeProps {
  projects: ProjectSummary[];
  /** The project open in the editor, if any. */
  currentId: string | null;
  busy: boolean;
  status: string;
  onOpen: (id: string) => void;
  onCreate: (request: NewProjectRequest) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: (file: File) => void;
  onOpenDemo: () => void;
  /** Goes back to the open project. Only shown when one is open. */
  onBack?: () => void;
  /** Show the New project form straight away. */
  startCreating?: boolean;
}

type SortKey = 'recent' | 'name';

const formatDuration = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function formatUpdated(iso: string) {
  const date = new Date(iso);
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The start screen: every saved project, with create, open, rename, duplicate, download and delete.
 * It is the first thing shown when no project is open, and the project menu in the header leads back here.
 */
export function ProjectHome(props: ProjectHomeProps) {
  const { projects, currentId, busy } = props;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('recent');
  const [filter, setFilter] = useState<'all' | 'analyzed' | 'noaudio'>('all');
  const [creating, setCreating] = useState(!!props.startCreating);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byFilter = projects.filter((p) => filter === 'all' || (filter === 'analyzed' ? p.analyzed : !p.hasAudio));
    const list = q ? byFilter.filter((p) => p.name.toLowerCase().includes(q)) : byFilter;
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [projects, query, sort, filter]);

  return (
    <div className="home" aria-busy={busy}>
      <header className="home-top">
        <div className="home-brand">
          <BrandMark />
          <span className="home-brand-name">CueForge</span>
          <span className="version-pill">grandMA3 2.5</span>
        </div>
        {!creating && <div className="home-top-actions">
          {props.onBack && currentId && (
            <button type="button" className="btn" onClick={props.onBack} disabled={busy}>
              <ArrowLeft size={14} aria-hidden="true" /> Back to project
            </button>
          )}
          <label className={`btn ${busy ? 'is-disabled' : ''}`}>
            <FolderOpen size={14} aria-hidden="true" /> Open file
            <input type="file" className="visually-hidden" accept=".cueforge,.json" disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) props.onImport(file);
                event.target.value = '';
              }} />
          </label>
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)} disabled={busy}>
            <Plus size={14} aria-hidden="true" /> New project
          </button>
        </div>}
      </header>

      <main className={projects.length && !creating ? "home-main" : "home-main home-single"}>
        {creating && (
          <NewProjectForm busy={busy} onCancel={() => setCreating(false)}
            onCreate={(request) => { setCreating(false); props.onCreate(request); }} />
        )}

        {!creating && projects.length > 0 && (
          <nav className="home-library" aria-label="Library">
            {([['all', 'All shows', projects.length], ['analyzed', 'Analyzed', projects.filter((p) => p.analyzed).length], ['noaudio', 'No audio yet', projects.filter((p) => !p.hasAudio).length]] as const).map(([key, label, count]) => (
              <button key={key} type="button" className={`home-library-item ${filter === key ? 'is-on' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                <span>{label}</span><span className="home-library-count">{count}</span>
              </button>
            ))}
            <button type="button" className="home-template" onClick={props.onOpenDemo} disabled={busy}>
              <Sparkles size={16} aria-hidden="true" />
              <span><strong>Demo show</strong><small>Opens as a new copy, so your shows stay untouched.</small></span>
            </button>
          </nav>
        )}

        {!creating && <section className="home-list" aria-labelledby="home-projects-title">
          <div className="home-list-head">
            <h1 id="home-projects-title">Projects</h1>
            <span className="home-count">{shown.length}</span>
            {projects.length > 0 && (
              <div className="home-filters">
                <label className="home-search">
                  <Search size={14} aria-hidden="true" />
                  <span className="visually-hidden">Search projects</span>
                  <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <label className="home-sort">
                  <span className="visually-hidden">Sort projects</span>
                  <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                    <option value="recent">Last edited</option>
                    <option value="name">Name</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {projects.length === 0 ? (
            <div className="home-empty">
              <AudioLines size={28} aria-hidden="true" />
              <h2>Start your first show</h2>
              <p>Create a project from a song, or open the demo to see how CueForge works. Projects are saved in this browser with their audio and stems.</p>
              <div className="home-empty-actions">
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)} disabled={busy}>
                  <Plus size={14} aria-hidden="true" /> New project
                </button>
                <button type="button" className="btn" onClick={props.onOpenDemo} disabled={busy}>
                  <Sparkles size={14} aria-hidden="true" /> Open the demo
                </button>
              </div>
            </div>
          ) : shown.length === 0 ? (
            <p className="home-note">{query.trim() ? `No projects match "${query.trim()}".` : "No projects in this category."} <button type="button" className="btn btn-sm" onClick={() => { setQuery(""); setFilter("all"); }}>Show all</button></p>
          ) : (
            <ul className="home-rows" aria-label="Saved projects">
              {shown.map((project) => (
                <ProjectRow key={project.id} project={project} isCurrent={project.id === currentId} busy={busy}
                  renaming={renamingId === project.id} deleting={deletingId === project.id}
                  onOpen={() => props.onOpen(project.id)}
                  onStartRename={() => { setDeletingId(null); setRenamingId(project.id); }}
                  onRename={(name) => { setRenamingId(null); if (name !== project.name) props.onRename(project.id, name); }}
                  onCancelRename={() => setRenamingId(null)}
                  onDuplicate={() => props.onDuplicate(project.id)}
                  onDownload={() => props.onDownload(project.id)}
                  onStartDelete={() => { setRenamingId(null); setDeletingId(project.id); }}
                  onDelete={() => { setDeletingId(null); props.onDelete(project.id); }}
                  onCancelDelete={() => setDeletingId(null)} />
              ))}
            </ul>
          )}
        </section>}

        {!creating && <p className="home-status" role="status">{props.status}</p>}
      </main>
    </div>
  );
}

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isAudioFile = (f: File) => f.type.startsWith('audio/') || /\.(wav|mp3|flac|aiff?|ogg|m4a)$/i.test(f.name);

function NewProjectForm({ busy, onCreate, onCancel }: { busy: boolean; onCreate: (r: NewProjectRequest) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [audio, setAudio] = useState<File | undefined>();
  const [stems, setStems] = useState<File[]>([]);
  const [draggingStems, setDraggingStems] = useState(false);
  const [chart, setChart] = useState<File | undefined>();
  const [draggingChart, setDraggingChart] = useState(false);
  const [dragging, setDragging] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { nameRef.current?.focus(); }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim() || audio?.name.replace(/\.[^.]+$/, '') || stems[0]?.name.replace(/\.[^.]+$/, '').replace(/[\s_-]*(drums?|bass|vocals?|other|keys|gtr|guitar)$/i, '') || chart?.name.replace(/\.[^.]+$/, '') || 'Untitled project';
    onCreate({ name: trimmed, audio, stems, chart });
  };
  return (
    <form className="home-new" onSubmit={submit} aria-label="New project" onKeyDown={e => { if (e.key === "Escape" && !busy) onCancel(); }}>
      <div className="home-new-head">
        <h2>New project</h2>
      </div>
      <label className="field-label">Name
        <input ref={nameRef} type="text" value={name} maxLength={120} placeholder={audio ? audio.name.replace(/\.[^.]+$/, '') : 'Song or show name'}
          onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="home-audio-field">
        <span>Song audio <small>(optional)</small></span>
        <label className={`home-audio-drop ${dragging ? 'is-dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = Array.from(e.dataTransfer.files).find(isAudioFile);
            if (file) setAudio(file);
          }}>
          <AudioLines size={18} aria-hidden="true" />
          <span>
            <strong title={audio?.name}>{audio ? audio.name : 'Choose the full mix'}</strong>
            <small>{audio ? 'Click to choose another file' : 'Drop a single audio file'}</small>
          </span>
          <input type="file" className="visually-hidden" accept="audio/*" aria-label="Song audio" onChange={(e) => setAudio(e.target.files?.[0] ?? undefined)} />
        </label>
      </div>
      <div className="home-audio-field home-stems-field">
        <span>Stems <small>(optional)</small></span>
        <label className={`home-audio-drop ${draggingStems ? 'is-dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDraggingStems(true); }}
          onDragLeave={() => setDraggingStems(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingStems(false);
            const files = Array.from(e.dataTransfer.files).filter(isAudioFile);
            if (files.length) setStems(files);
          }}>
          <Layers size={18} aria-hidden="true" />
          <span>
            <strong>{stems.length ? `${stems.length} stem${stems.length === 1 ? '' : 's'}` : 'Choose the stems'}</strong>
            <small title={stems.map((f) => f.name).join(', ')}>{stems.length ? stems.map((f) => f.name).join(', ') : 'Drop multiple audio files'}</small>
          </span>
          <input type="file" className="visually-hidden" accept="audio/*" multiple aria-label="Stems"
            onChange={(e) => setStems(Array.from(e.target.files ?? []))} />
        </label>
      </div>
      <div className="home-audio-field home-chart-field">
        <span>Chord chart <small>(optional)</small></span>
        <label className={`home-audio-drop ${draggingChart ? 'is-dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDraggingChart(true); }}
          onDragLeave={() => setDraggingChart(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingChart(false);
            const file = Array.from(e.dataTransfer.files).find(isPdfFile);
            if (file) setChart(file);
          }}>
          <FileText size={18} aria-hidden="true" />
          <span>
            <strong title={chart?.name}>{chart ? chart.name : 'Choose the chart PDF'}</strong>
            <small>{chart ? 'Click to choose another file' : 'Drop a Planning Center PDF'}</small>
          </span>
          <input type="file" className="visually-hidden" accept="application/pdf,.pdf" aria-label="Chord chart PDF"
            onChange={(e) => setChart(e.target.files?.[0] ?? undefined)} />
        </label>
      </div>
      <div className="home-new-actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>Create project</button>
      </div>
    </form>
  );
}

interface RowProps {
  project: ProjectSummary;
  isCurrent: boolean;
  busy: boolean;
  renaming: boolean;
  deleting: boolean;
  onOpen: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onCancelRename: () => void;
  onDuplicate: () => void;
  onDownload: () => void;
  onStartDelete: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
}

function ProjectRow({ project, isCurrent, busy, renaming, deleting, ...on }: RowProps) {
  const [name, setName] = useState(project.name);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) { setName(project.name); requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); }); }
  }, [renaming, project.name]);

  return (
    <li className={`home-row ${isCurrent ? 'is-current' : ''}`} style={{ '--tile': tileColor(project.id) } as React.CSSProperties}>
      {renaming ? (
        <form className="home-row-rename" onSubmit={(e) => { e.preventDefault(); if (name.trim()) on.onRename(name.trim()); }}>
          <label className="visually-hidden" htmlFor={`rename-${project.id}`}>New name for {project.name}</label>
          <input id={`rename-${project.id}`} ref={inputRef} type="text" value={name} maxLength={120}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); on.onCancelRename(); } }} />
          <button type="submit" className="btn btn-sm btn-primary" disabled={!name.trim()}>Save name</button>
          <button type="button" className="btn btn-sm" onClick={on.onCancelRename}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="home-row-open" onClick={on.onOpen} disabled={busy}
          aria-label={`Open ${project.name}`}>
          <span className="home-row-name">
            <strong>{project.name}</strong>
            {isCurrent && <span className="home-badge is-current">Open now</span>}
          </span>
          <span className="home-row-meta">
            <span>{formatDuration(project.durationSeconds)}</span>
            {project.bpm > 0 && <span>{Math.round(project.bpm * 10) / 10} BPM</span>}
            <span>{project.markerCount} cue{project.markerCount === 1 ? '' : 's'}</span>
            {project.stemCount > 0 && <span>{project.stemCount} stem{project.stemCount === 1 ? '' : 's'}</span>}
            {!project.hasAudio && <span className="home-badge">No audio</span>}
            {project.analyzed && <span className="home-badge is-ok">Analyzed</span>}
          </span>
          <span className="home-row-date">{formatUpdated(project.updatedAt)}</span>
        </button>
      )}

      {deleting ? (
        <div className="home-row-confirm" role="alert">
          <span>Delete “{project.name}” and its audio from this browser?</span>
          <button type="button" className="btn btn-sm btn-danger" onClick={on.onDelete} disabled={busy}>Delete {project.name}</button>
          <button type="button" className="btn btn-sm" onClick={on.onCancelDelete}>Keep it</button>
        </div>
      ) : !renaming && (
        <div className="home-row-actions">
          <button type="button" className="icon-btn" onClick={on.onStartRename} disabled={busy} aria-label={`Rename ${project.name}`} title="Rename"><Pencil size={14} /></button>
          <button type="button" className="icon-btn" onClick={on.onDuplicate} disabled={busy} aria-label={`Duplicate ${project.name}`} title="Duplicate"><Copy size={14} /></button>
          <button type="button" className="icon-btn" onClick={on.onDownload} disabled={busy} aria-label={`Download ${project.name}`} title="Download a backup with audio"><Download size={14} /></button>
          <button type="button" className="icon-btn is-danger" onClick={on.onStartDelete} disabled={busy} aria-label={`Delete ${project.name}`} title="Delete"><Trash2 size={14} /></button>
        </div>
      )}
    </li>
  );
}

const TILE_COLORS = ['#3d7bff', '#22c39a', '#e9d23a', '#ff7a1a', '#ff4f7b', '#b06bff', '#4cc2ff'];
/** A stable colour per show, so a tile keeps its colour between visits. */
function tileColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return TILE_COLORS[Math.abs(h) % TILE_COLORS.length];
}
