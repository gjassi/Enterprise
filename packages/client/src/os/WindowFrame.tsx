import { memo, useRef, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { AppId, Rect } from '@enterprise/shared';
import { closeApp, countRender, deskSize, focusApp, minSize, minimizeApp, setRect, toggleMaximize } from './store';

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

interface Props {
  id: AppId;
  title: string;
  rect: Rect;
  z: number;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
  /** Login lockdown: maximized, no title bar controls, can't move. */
  locked?: boolean;
  children: ReactNode;
}

/**
 * A COS-9 window. Moving and resizing never touch React state: pointer moves
 * are coalesced into one style write per animation frame (transform for
 * position, width/height for size), and the final rect is committed once on
 * release.
 */
export const WindowFrame = memo(function WindowFrame({ id, title, rect, z, focused, minimized, maximized, locked, children }: Props) {
  countRender(`window:${id}`);
  const ref = useRef<HTMLDivElement>(null);

  function track(e: RPointerEvent, apply: (dx: number, dy: number) => Rect) {
    const el = ref.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    let next = rect;
    let raf = 0;
    const root = el.closest('.cos');
    el.classList.add('moving');
    root?.classList.add('dragging');
    const paint = () => {
      raf = 0;
      el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      el.style.width = `${next.w}px`;
      el.style.height = `${next.h}px`;
    };
    const move = (ev: PointerEvent) => {
      next = apply(ev.clientX - sx, ev.clientY - sy);
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      paint();
      el.classList.remove('moving');
      root?.classList.remove('dragging');
      if (next !== rect) setRect(id, next);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  function onTitleDown(e: RPointerEvent) {
    if ((e.target as HTMLElement).closest('.cos-controls')) return;
    focusApp(id);
    if (maximized || locked) return;
    const d = deskSize();
    track(e, (dx, dy) => ({
      ...rect,
      x: Math.min(Math.max(rect.x + dx, -rect.w + 120), d.w - 120),
      y: Math.min(Math.max(rect.y + dy, 0), d.h - 32),
    }));
  }

  function onResizeDown(edge: Edge, e: RPointerEvent) {
    e.stopPropagation();
    focusApp(id);
    const min = minSize(id);
    const d = deskSize();
    track(e, (dx, dy) => {
      let { x, y, w, h } = rect;
      if (edge.includes('e')) w = Math.min(Math.max(rect.w + dx, min.w), d.w - x);
      if (edge.includes('s')) h = Math.min(Math.max(rect.h + dy, min.h), d.h - y);
      if (edge.includes('w')) {
        const nx = Math.min(Math.max(rect.x + dx, 0), rect.x + rect.w - min.w);
        w = rect.w + (rect.x - nx);
        x = nx;
      }
      if (edge.includes('n')) {
        const ny = Math.min(Math.max(rect.y + dy, 0), rect.y + rect.h - min.h);
        h = rect.h + (rect.y - ny);
        y = ny;
      }
      return { x, y, w, h };
    });
  }

  const cls = ['cos-window', focused && 'focused', minimized && 'minimized', maximized && 'maximized', locked && 'locked'].filter(Boolean).join(' ');
  return (
    <div
      ref={ref}
      className={cls}
      style={{ transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`, width: rect.w, height: rect.h, zIndex: z }}
      onPointerDownCapture={() => focusApp(id)}
      role="dialog"
      aria-label={title}
    >
      {!locked && (
        <div className="cos-titlebar" onPointerDown={onTitleDown} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('.cos-controls')) toggleMaximize(id); }}>
          <span className="cos-title">{title}</span>
          <span className="cos-controls">
            <button className="cos-ctl" onClick={() => minimizeApp(id)} aria-label="Minimize" title="Minimize">
              <svg viewBox="0 0 10 10"><rect x="1" y="7" width="8" height="1.6" fill="currentColor" /></svg>
            </button>
            <button className="cos-ctl" onClick={() => toggleMaximize(id)} aria-label={maximized ? 'Restore' : 'Full screen'} title={maximized ? 'Restore' : 'Full screen'}>
              {maximized
                ? <svg viewBox="0 0 10 10"><path d="M3 1h6v6H7.5V2.5H3z M1 3h6v6H1z" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
                : <svg viewBox="0 0 10 10"><rect x="1.2" y="1.2" width="7.6" height="7.6" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>}
            </button>
            <button className="cos-ctl close" onClick={() => closeApp(id)} aria-label="Close" title="Close">
              <svg viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.5" /></svg>
            </button>
          </span>
        </div>
      )}
      <div className="cos-window-body">{children}</div>
      {!maximized && !locked && EDGES.map((edge) => (
        <div key={edge} className={`cos-resize ${edge}`} onPointerDown={(e) => onResizeDown(edge, e)} />
      ))}
    </div>
  );
});
