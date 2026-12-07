import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { closeMenu, ui, useStore } from './store';

export function ContextMenu() {
  const menu = useStore(ui, (u) => u.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  // Keep the menu on screen.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, innerWidth - r.width - 4), y: Math.min(menu.y, innerHeight - r.height - 4) });
    ref.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) closeMenu(); };
    addEventListener('pointerdown', away, true);
    addEventListener('blur', closeMenu);
    addEventListener('resize', closeMenu);
    return () => {
      removeEventListener('pointerdown', away, true);
      removeEventListener('blur', closeMenu);
      removeEventListener('resize', closeMenu);
    };
  }, [menu]);

  if (!menu) return null;
  return (
    <div
      ref={ref}
      className="cos-menu"
      role="menu"
      style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((item) => (
        <div key={item.label}>
          {item.separatorBefore && <hr />}
          <button role="menuitem" disabled={item.disabled} onClick={() => { closeMenu(); item.action(); }}>{item.label}</button>
        </div>
      ))}
    </div>
  );
}
