import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  { title: 'Playback', keys: [
    ['Space', 'Play / pause'],
    ['← / →', 'Previous / next beat'],
    ['Shift + ← / →', 'Previous / next bar'],
    ['Home / End', 'Start / end of the song'],
    ['C', 'Metronome on / off'],
  ] },
  { title: 'Timeline', keys: [
    ['+ / −', 'Zoom in / out'],
    ['0', 'Fit the whole song'],
    ['Ctrl or Alt + wheel over the timeline', 'Zoom at the pointer (not the page)'],
    ['Shift + wheel or trackpad swipe', 'Scroll'],
    ['Hold the middle button and drag', 'Scroll (hand)'],
    ['Drag a section edge', 'Move where the section starts (arrow keys when focused)'],
    ['S', 'Snap playhead and cues on / off'],
    ['Alt + click or drag', 'Move the playhead freely'],
    ['G', 'Grid on / off'],
  ] },
  { title: 'Cues', keys: [
    ['M', 'Add a cue at the playhead'],
    ['F2 or double-click', 'Rename the cue in place'],
    ['Right-click a cue', 'Rename, restore the analysis name, jump, delete'],
    ['← / → on a flag', 'Nudge the cue'],
    ['Alt while dragging', 'Move without snapping'],
    ['Shift / Ctrl + click a flag', 'Add the cue to the selection'],
    ['Click / Ctrl + click a cue', 'Select it / add or remove it'],
    ['Shift + click a cue', 'Select every cue from the last one clicked'],
    ['Drag in the Cues lane', 'Select the cues inside the box (Ctrl or Shift: add)'],
    ['Drag a selected cue', 'Move all the selected cues together'],
    ['Alt + ← / →', 'Move the selected cues one beat (with Shift: 10 ms)'],
    ['Ctrl + A', 'Select every cue'],
    ['Ctrl + C / Ctrl + X', 'Copy / cut the selected cues'],
    ['Ctrl + V', 'Paste them at the playhead (spacing kept)'],
    ['Ctrl + D', 'Duplicate the selected cues one beat later'],
    ['Delete', 'Delete the selected cues'],
    ['Ctrl + Z', 'Undo cue edit'],
    ['Ctrl + Y / Ctrl + Shift + Z', 'Redo cue edit'],
    ['Esc', 'Clear the selection'],
  ] },
  { title: 'App', keys: [
    ['1 – 4', 'Import, Analyze, Review, Export'],
    ['Ctrl + S', 'Save now'],
    ['Ctrl + Shift + S', 'Download a backup'],
    ['?', 'This list'],
  ] },
];

/** Every keyboard shortcut, opened with "?". */
export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    return () => dialog?.close?.();
  }, []);
  return (
    <dialog ref={ref} className="shortcuts-dialog" aria-label="Keyboard shortcuts" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="shortcuts-head">
        <h2>Keyboard shortcuts</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close shortcuts"><X size={16} /></button>
      </div>
      <div className="shortcuts-grid">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.keys.map(([key, what]) => (
                <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
