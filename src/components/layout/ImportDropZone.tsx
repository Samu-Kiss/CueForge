import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';

export interface ImportDropZoneProps {
  title: string;
  hint: string;
  buttonLabel: string;
  accept: string;
  multiple?: boolean;
  icon: ReactNode;
  onFiles: (e: ChangeEvent<HTMLInputElement>) => unknown;
  disabled?: boolean;
  /** Extra actions beside the file button. */
  children?: ReactNode;
}

/** A drop target with a file button; dropped files go through the same handler as the button. */
export function ImportDropZone({ title, hint, buttonLabel, accept, multiple, icon, onFiles, disabled, children }: ImportDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`import-drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => { if (disabled) return; e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const input = inputRef.current;
        if (disabled || !input || e.dataTransfer.files.length === 0) return;
        const files = new DataTransfer();
        const dropped = Array.from(e.dataTransfer.files).filter((f) =>
          accept.startsWith('audio') ? f.type.startsWith('audio') || /\.(wav|mp3|flac|aiff?|ogg|m4a)$/i.test(f.name)
          : accept.includes('pdf') ? f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
          : true);
        (multiple ? dropped : dropped.slice(0, 1)).forEach((f) => files.items.add(f));
        if (files.files.length === 0) return;
        input.files = files.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }}
    >
      <span className="import-drop-icon" aria-hidden="true">{icon}</span>
      <span className="import-drop-title">{title}</span>
      <span className="import-drop-hint">{hint}</span>
      <div className="import-drop-actions">
        <label className={`btn ${disabled ? 'is-disabled' : ''}`}>
          {buttonLabel}
          <input ref={inputRef} type="file" accept={accept} multiple={multiple} disabled={disabled}
            onChange={(e) => { void onFiles(e); }} className="visually-hidden" />
        </label>
        {children}
      </div>
    </div>
  );
}
