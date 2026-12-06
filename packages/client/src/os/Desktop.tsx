import { memo, useCallback, useEffect, useMemo, useRef, type PointerEvent as RPointerEvent } from 'react';
import { APP_IDS, type AppId, type OsState } from '@enterprise/shared';
import { APPS } from './apps';
import { Bar } from './Bar';
import { ContextMenu } from './ContextMenu';
import { ErrorBoundary } from './ErrorBoundary';
import { enterFullscreen, exitFullscreen, isFullscreen, useDocumentVisible } from './fullscreen';
import {
  closeApp, closeMenu, countRender, deskSize, fitRect, focusApp, moveIcon, openApp, openMenu, os, pinApp,
  promptFocus, remPx, selectIcon, useAvailable, topVisible, ui, unpinApp, useStore,
} from './store';
import { WindowFrame } from './WindowFrame';

/** Wallpaper layer: its own compositor layer, repainted only when the choice changes. */
export const Wallpaper = memo(function Wallpaper() {
  const wallpaper = useStore(os, (s) => s.wallpaper);
  const at = useStore(os, (s) => s.wallpaperAt);
  if (wallpaper === 'custom' && at) {
    return <div className="cos-wallpaper"><div className="wp wp-custom" style={{ backgroundImage: `url(/api/os/wallpaper?v=${at})` }} /></div>;
  }
  return <div className="cos-wallpaper"><div className={`wp wp-${wallpaper === 'custom' ? 'horizon' : wallpaper}`} /></div>;
});

export function Desktop() {
  countRender('desktop');
  const rootRef = useRef<HTMLDivElement>(null);

  // Keyboard: Ctrl/Cmd+K anywhere focuses the Terminal prompt; Esc closes a menu, else focuses the prompt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusTerminalPrompt(true);
      } else if (e.key === 'Escape') {
        if (ui.get().menu) return closeMenu();
        if (focusTerminalPrompt(false)) e.preventDefault();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  function onDeskContext(e: React.MouseEvent) {
    // Only the wallpaper itself, not icons or windows.
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    const full = isFullscreen();
    openMenu(e.clientX, e.clientY, [
      { label: full ? 'Exit full screen' : 'Enter full screen', action: () => { (full ? exitFullscreen() : enterFullscreen()).catch(() => {}); } },
      { label: 'Change wallpaper', action: () => { ui.set((u) => ({ ...u, settingsSection: 'appearance' })); openApp('settings'); } },
    ]);
  }

  return (
    <div className="cos" ref={rootRef} onContextMenu={(e) => e.preventDefault()}>
      <Wallpaper />
      <div className="cos-desk" onContextMenu={onDeskContext} onPointerDown={(e) => { if (e.target === e.currentTarget) selectIcon(null); }}>
        <DesktopIcons />
        <Windows />
      </div>
      <Bar />
      <ContextMenu />
    </div>
  );
}

/** Focus the Enterprise prompt. With `open`, opens or restores the Terminal first. */
function focusTerminalPrompt(open: boolean): boolean {
  const w = os.get().windows.enterprise;
  if (!w?.open || w.minimized) {
    if (!open) return false;
    if (w?.open) focusApp('enterprise'); else openApp('enterprise');
  } else {
    focusApp('enterprise');
  }
  // The window may have just mounted or un-hidden; focus after it paints.
  requestAnimationFrame(() => promptFocus.current?.());
  return true;
}

/* ---------- Windows ---------- */

function Windows() {
  const windows = useStore(os, (s) => s.windows);
  const zOrder = useStore(os, (s) => s.zOrder);
  const focused = useStore(os, topVisible);
  const docVisible = useDocumentVisible();
  const available = useAvailable();

  // A maximized window covers everything below it: those windows count as hidden.
  const coveredBelow = useMemo(() => {
    for (let i = zOrder.length - 1; i >= 0; i--) {
      const w = windows[zOrder[i]!];
      if (w?.open && !w.minimized && w.maximized) return i;
    }
    return -1;
  }, [windows, zOrder]);

  // Stable DOM order (APP_IDS); stacking comes from z-index, so focusing never moves DOM nodes.
  return (
    <>
      {APP_IDS.map((id) => {
        const w = windows[id];
        if (!w?.open || !available(id)) return null;
        const zi = zOrder.indexOf(id);
        const active = docVisible && !w.minimized && zi >= coveredBelow;
        return (
          <WindowFrame
            key={id}
            id={id}
            title={APPS[id].title}
            rect={w.rect ?? fitRect(id, null)}
            z={10 + Math.max(0, zi)}
            focused={focused === id}
            minimized={w.minimized}
            maximized={w.maximized}
          >
            <AppBody id={id} active={active} focused={focused === id} />
          </WindowFrame>
        );
      })}
    </>
  );
}

/** Memoized so window moves/resizes (which re-render the frame) never re-render the app. */
const AppBody = memo(function AppBody({ id, active, focused }: { id: AppId; active: boolean; focused: boolean }) {
  const App = APPS[id].component;
  const close = useCallback(() => closeApp(id), [id]);
  return (
    <ErrorBoundary name={APPS[id].title}>
      <App active={active} focused={focused} close={close} />
    </ErrorBoundary>
  );
});

/* ---------- Desktop icons ---------- */

function DesktopIcons() {
  const icons = useStore(os, (s) => s.icons);
  const pinned = useStore(os, (s) => s.pinned);
  const selected = useStore(ui, (u) => u.selectedIcon);
  const available = useAvailable();
  return (
    <>
      {APP_IDS.filter(available).map((id) => (
        <DesktopIcon key={id} id={id} pos={icons[id]} selected={selected === id} pinned={pinned.includes(id)} onSelect={selectIcon} />
      ))}
    </>
  );
}

const ICON_PAD_REM = 0.75;
const ICON_CELL_REM = 6.5;

const DesktopIcon = memo(function DesktopIcon({ id, pos, selected, pinned, onSelect }: {
  id: AppId; pos: OsState['icons'][AppId]; selected: boolean; pinned: boolean; onSelect: (id: AppId) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const app = APPS[id];

  /** Drag with a 4px threshold; snaps to the nearest grid cell (swapping with any icon already there). */
  function onDown(e: RPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    onSelect(id);
    const el = ref.current!;
    const rem = remPx();
    const cell = ICON_CELL_REM * rem;
    const pad = ICON_PAD_REM * rem;
    const baseX = pad + pos.col * cell;
    const baseY = pad + pos.row * cell;
    const sx = e.clientX;
    const sy = e.clientY;
    let x = baseX;
    let y = baseY;
    let dragging = false;
    let raf = 0;
    const paint = () => { raf = 0; el.style.transform = `translate3d(${x}px, ${y}px, 0)`; };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!dragging && Math.hypot(dx, dy) < 4) return;
      if (!dragging) { dragging = true; el.classList.add('dragging'); }
      x = baseX + dx;
      y = baseY + dy;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      if (!dragging) return;
      el.classList.remove('dragging');
      const d = deskSize();
      const maxCol = Math.max(0, Math.floor((d.w - pad) / cell) - 1);
      const maxRow = Math.max(0, Math.floor((d.h - pad) / cell) - 1);
      const col = Math.min(maxCol, Math.max(0, Math.round((x - pad) / cell)));
      const row = Math.min(maxRow, Math.max(0, Math.round((y - pad) / cell)));
      el.style.transform = '';
      moveIcon(id, col, row);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  return (
    <button
      ref={ref}
      className={`cos-icon ${selected ? 'selected' : ''}`}
      style={{ transform: `translate3d(calc(${ICON_PAD_REM}rem + ${pos.col} * var(--icon-cell)), calc(${ICON_PAD_REM}rem + ${pos.row} * var(--icon-cell)), 0)` }}
      onPointerDown={onDown}
      onDoubleClick={() => openApp(id)}
      onKeyDown={(e) => { if (e.key === 'Enter') openApp(id); }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(id);
        openMenu(e.clientX, e.clientY, [
          { label: 'Open', action: () => openApp(id) },
          pinned ? { label: 'Unpin from bar', action: () => unpinApp(id) } : { label: 'Pin to bar', action: () => pinApp(id) },
        ]);
      }}
      aria-label={app.title}
    >
      <span className="cos-glyph"><app.Icon /></span>
      <span className="cos-icon-label">{app.label.split('\n').map((l, i) => <span key={i} style={{ display: 'block' }}>{l}</span>)}</span>
    </button>
  );
});
