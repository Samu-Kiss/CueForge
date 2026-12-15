import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Copy, Download, LayoutGrid, Pencil, Plus, Trash2 } from 'lucide-react';

export interface ProjectMenuProps {
  name: string;
  status: string;
  busy: boolean;
  onShowProjects: () => void;
  onNewProject: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDownload: () => void;
  onDelete: () => void;
}

type Mode = 'menu' | 'rename' | 'delete';

/** The open project's name in the header. It opens the actions for this project and leads to the project list. */
export function ProjectMenu({ name, status, busy, onShowProjects, onNewProject, onRename, onDuplicate, onDownload, onDelete }: ProjectMenuProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('menu');
  const [draft, setDraft] = useState(name);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = (restoreFocus = true) => {
    setOpen(false);
    setMode('menu');
    if (restoreFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) close(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'rename') requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
    else rootRef.current?.querySelector<HTMLElement>('.project-menu-pop [role="menuitem"], .project-menu-pop button')?.focus();
  }, [open, mode]);

  const run = (action: () => void) => { close(); action(); };

  return (
    <div className="project-menu" ref={rootRef}>
      <button ref={buttonRef} type="button" className="project-menu-button" aria-haspopup="menu" aria-expanded={open}
        onClick={() => { setDraft(name); setMode('menu'); setOpen((v) => !v); }} title="Project actions">
        <span className="project-menu-name tape">{name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <span className="project-menu-status" role="status">{status}</span>

      {open && (
        <div className="project-menu-pop">
          {mode === 'menu' && (
            <div role="menu" aria-label={`Project ${name}`} onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
              e.preventDefault();
              const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
              const at = items.indexOf(document.activeElement as HTMLElement);
              items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
            }}>
              <button type="button" role="menuitem" onClick={() => run(onShowProjects)}><LayoutGrid size={14} aria-hidden="true" /> All projects</button>
              <button type="button" role="menuitem" onClick={() => run(onNewProject)} disabled={busy}><Plus size={14} aria-hidden="true" /> New project</button>
              <div className="project-menu-sep" role="separator" />
              <button type="button" role="menuitem" onClick={() => setMode('rename')} disabled={busy}><Pencil size={14} aria-hidden="true" /> Rename</button>
              <button type="button" role="menuitem" onClick={() => run(onDuplicate)} disabled={busy}><Copy size={14} aria-hidden="true" /> Duplicate</button>
              <button type="button" role="menuitem" onClick={() => run(onDownload)} disabled={busy}><Download size={14} aria-hidden="true" /> Download backup</button>
              <div className="project-menu-sep" role="separator" />
              <button type="button" role="menuitem" className="is-danger" onClick={() => setMode('delete')} disabled={busy}><Trash2 size={14} aria-hidden="true" /> Delete project…</button>
            </div>
          )}
          {mode === 'rename' && (
            <form className="project-menu-form" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) run(() => onRename(draft.trim())); }}>
              <label className="field-label">Project name
                <input ref={inputRef} type="text" value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} />
              </label>
              <div className="project-menu-form-actions">
                <button type="button" className="btn btn-sm" onClick={() => setMode('menu')}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={!draft.trim() || draft.trim() === name}>Save name</button>
              </div>
            </form>
          )}
          {mode === 'delete' && (
            <div className="project-menu-form" role="alertdialog" aria-label="Delete project">
              <p>Delete “{name}” and its audio and stems from this browser? This cannot be undone. Download a backup first if you may need it.</p>
              <div className="project-menu-form-actions">
                <button type="button" className="btn btn-sm" onClick={() => setMode('menu')}>Keep it</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => run(onDelete)}>Delete {name}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
