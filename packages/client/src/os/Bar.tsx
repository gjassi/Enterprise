import { memo, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { APP_IDS, type AppId } from '@enterprise/shared';
import { APPS } from './apps';
import { AppSearch } from './AppSearch';
import { useDocumentVisible } from './fullscreen';
import {
  closeApp, countRender, gameClock, isAvailable, openApp, openMenu, os, pinApp, setPinned, toggleFromBar, topVisible, ui, unpinApp, useAvailable, useStore,
} from './store';
import { gameClock as formatClock } from '../enterprise/ui';
import { useSession } from './session';

export const Bar = memo(function Bar() {
  countRender('bar');
  const allPinned = useStore(os, (s) => s.pinned);
  const windows = useStore(os, (s) => s.windows);
  const focused = useStore(os, topVisible);
  const available = useAvailable();
  const pinned = allPinned.filter(available);
  const openUnpinned = APP_IDS.filter((id) => available(id) && windows[id]?.open && !pinned.includes(id));
  const listRef = useRef<HTMLDivElement>(null);

  /** Drag-to-reorder: siblings slide via inline transforms; order commits once on release. */
  function onPinnedDown(id: AppId, e: RPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    const list = listRef.current;
    if (!list) return;
    const items = [...list.querySelectorAll<HTMLElement>('[data-pinned]')];
    const from = pinned.indexOf(id);
    const el = items[from]!;
    const rects = items.map((n) => n.getBoundingClientRect());
    const step = rects.length > 1 ? rects[1]!.left - rects[0]!.left : rects[0]!.width;
    const sx = e.clientX;
    let dx = 0;
    let to = from;
    let dragging = false;
    let raf = 0;
    const paint = () => {
      raf = 0;
      el.style.transform = `translateX(${dx}px)`;
      items.forEach((n, i) => {
        if (i === from) return;
        const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
        n.style.transform = shift ? `translateX(${shift}px)` : '';
      });
    };
    const move = (ev: PointerEvent) => {
      dx = ev.clientX - sx;
      if (!dragging && Math.abs(dx) < 5) return;
      if (!dragging) { dragging = true; el.classList.add('dragging'); }
      const center = rects[from]!.left + rects[from]!.width / 2 + dx;
      to = rects.reduce((best, r, i) => (Math.abs(r.left + r.width / 2 - center) < Math.abs(rects[best]!.left + rects[best]!.width / 2 - center) ? i : best), from);
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      if (!dragging) return toggleFromBar(id);
      const order = [...pinned];
      order.splice(to, 0, ...order.splice(from, 1));
      // Commit synchronously, then drop the temporary transforms without animating.
      items.forEach((n) => { n.style.transition = 'none'; });
      flushSync(() => setPinned([...order, ...allPinned.filter((p) => !isAvailable(p))]));
      items.forEach((n) => { n.style.transform = ''; n.classList.remove('dragging'); });
      requestAnimationFrame(() => items.forEach((n) => { n.style.transition = ''; }));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  const item = (id: AppId, isPinned: boolean) => {
    const app = APPS[id];
    const w = windows[id];
    const cls = ['cos-bar-item', w?.open && 'open', focused === id && 'focused'].filter(Boolean).join(' ');
    return (
      <button
        key={id}
        className={cls}
        data-pinned={isPinned || undefined}
        title={app.title}
        aria-label={app.title}
        onPointerDown={isPinned ? (e) => onPinnedDown(id, e) : undefined}
        // Pointer clicks on pinned items are handled in onPinnedDown; this catches keyboard activation.
        onClick={(e) => { if (!isPinned || e.detail === 0) toggleFromBar(id); }}
        onContextMenu={(e) => {
          e.preventDefault();
          // An open app is brought to view by a plain click, so its menu offers Close instead of Open.
          const first = w?.open ? { label: 'Close', action: () => closeApp(id) } : { label: 'Open', action: () => openApp(id) };
          openMenu(e.clientX, e.clientY - 8, [first, isPinned ? { label: 'Unpin', action: () => unpinApp(id) } : { label: 'Pin', action: () => pinApp(id) }]);
        }}
      >
        <span className="cos-glyph small"><app.Icon /></span>
      </button>
    );
  };

  return (
    <div className="cos-bar" onContextMenu={(e) => e.preventDefault()}>
      <div className="cos-bar-left">
        <PowerButton />
        <AppSearch />
      </div>
      <div className="cos-bar-apps" ref={listRef}>
        {pinned.map((id) => item(id, true))}
        {openUnpinned.length > 0 && pinned.length > 0 && <span className="cos-bar-sep" />}
        {openUnpinned.map((id) => item(id, false))}
      </div>
      <div className="cos-bar-right"><GameClockView /></div>
    </div>
  );
});

/** In-game clock: only while a company's clock is running. Ticks once a second, and only when visible. */
function GameClockView() {
  const clock = useStore(gameClock, (c) => c);
  const visible = useDocumentVisible();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!clock.active || !visible) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [clock.active, visible]);
  if (!clock.active) return null;
  return <span className="cos-clock" title="Game time since your company was founded">{formatClock(now + clock.offset, clock.foundedAt, clock.timeScale)}</span>;
}

/** The COS-9 label doubles as the power menu. */
function PowerButton() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const menuOpen = useStore(ui, (u) => !!u.menu);
  useEffect(() => { if (!menuOpen) setOpen(false); }, [menuOpen]);
  return (
    <button
      className="cos-bar-brand" aria-haspopup="menu" aria-expanded={open} title="Power"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setOpen(true);
        openMenu(r.left, r.top - 8, [
          { label: 'Reboot', action: () => void session.reboot() },
          { label: 'Log out', action: () => void session.logout() },
          { label: 'Shut down', action: () => void session.shutdown(), separatorBefore: true },
        ]);
      }}
    >
      COS-9
    </button>
  );
}
