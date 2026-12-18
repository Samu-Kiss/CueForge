import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface ContextMenuItem {
  label: string;
  onSelect: () => void;
  /** Shortcut hint shown on the right, e.g. "F2". */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  title: string;
  items: ContextMenuItem[];
}

/**
 * Right-click menu. Opens at the pointer (kept inside the window), takes focus, moves with
 * the arrow keys and closes with Esc, Tab, a click outside or after choosing an item.
 * Focus goes back to where it was.
 */
export function ContextMenu({ menu, onClose }: { menu: ContextMenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  const items = menu.items;
  // Callers pass a new onClose on every render; the listeners below are set up once.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({
      left: Math.max(4, Math.min(menu.x, window.innerWidth - box.width - 4)),
      top: Math.max(4, Math.min(menu.y, window.innerHeight - box.height - 4)),
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const menuEl = ref.current;
    menuEl?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const close = () => onCloseRef.current();
    const onPointer = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onScroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('wheel', onScroll, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('wheel', onScroll, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      // Give focus back only if nothing else took it (Rename focuses its name field).
      const active = document.activeElement;
      const unclaimed = !active || active === document.body || (menuEl?.contains(active) ?? false);
      if (unclaimed && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const move = (step: number) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + step + buttons.length) % buttons.length].focus();
  };

  return (
    <div ref={ref} className="context-menu" role="menu" aria-label={menu.title}
      style={{ left: place.left, top: place.top }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
        else if (e.key === 'Home') { e.preventDefault(); move(-1000); }
      }}>
      <div className="context-menu-title">{menu.title}</div>
      {items.map((item) => (
        <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
          className={item.danger ? 'is-danger' : undefined}
          onClick={() => { onClose(); item.onSelect(); }}>
          <span>{item.label}</span>{item.hint && <kbd>{item.hint}</kbd>}
        </button>
      ))}
    </div>
  );
}
