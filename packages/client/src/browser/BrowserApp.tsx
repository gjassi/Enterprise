import { useCallback, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import { BROWSER_HOME, MOD, toUrl, type ClientMsg, type MouseButton, type Phase, type ServerMsg } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { countRender } from '../os/store';

type PageState = Extract<ServerMsg, { t: 'page' }>;
type DialogState = Extract<ServerMsg, { t: 'dialog' }>;

const BUTTON: Record<number, MouseButton> = { 0: 'left', 1: 'middle', 2: 'right' };
const RECONNECT_MS = [500, 1000, 2000, 5000];

/** The remote browser is Linux Chromium: Cmd acts as Ctrl there, so Mac shortcuts (Cmd+A, Cmd+Z...) still work. */
function modifiers(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, withAlt = true) {
  return (withAlt && e.altKey ? MOD.alt : 0) | (e.ctrlKey || e.metaKey ? MOD.ctrl : 0) | (e.shiftKey ? MOD.shift : 0);
}

/**
 * COSMOS Navigator: a real Chromium running in a sealed container, streamed
 * into this window as JPEG frames. Frames are drawn straight to a canvas
 * (no React renders); one frame is in flight at a time, so a slow link drops
 * frames instead of queueing them. Hidden or minimized: the stream pauses,
 * and after a few minutes the server powers the browser down.
 */
export function BrowserApp({ active, focused }: AppProps) {
  countRender('browser');
  const [phase, setPhase] = useState<Phase | 'connecting' | 'lost'>('connecting');
  const [message, setMessage] = useState('');
  const [page, setPage] = useState<PageState>({ t: 'page', url: BROWSER_HOME, title: '', canBack: false, canForward: false, loading: false });
  const [addr, setAddr] = useState<string | null>(null); // non-null while editing
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [promptText, setPromptText] = useState('');
  const [rtt, setRtt] = useState<number | null>(null);
  const [view, setView] = useState<{ w: number; h: number } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<HTMLTextAreaElement>(null);
  const addrRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const viewRef = useRef({ w: 1024, h: 640 });
  const selectOnUp = useRef(false);

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  }, []);

  const stageSize = () => {
    const el = stageRef.current;
    return el ? { w: Math.max(200, Math.round(el.clientWidth)), h: Math.max(120, Math.round(el.clientHeight)) } : viewRef.current;
  };

  /* ---------- connection ---------- */
  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let drawing = false;
    let next: ArrayBuffer | null = null;

    const draw = async () => {
      if (drawing || !next) return;
      drawing = true;
      const data = next;
      next = null;
      try {
        // Draw as soon as it decodes (the canvas shows it on the next paint); no rAF, which a hidden page may never run.
        const bmp = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
        const c = canvasRef.current;
        if (c) {
          if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; }
          c.getContext('2d')!.drawImage(bmp, 0, 0);
        }
        bmp.close();
      } catch { /* a bad frame is skipped */ }
      drawing = false;
      send({ t: 'ack' });
      if (next) draw();
    };

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/browser/ws`);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;
      let greeted = false;
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') { next = ev.data as ArrayBuffer; draw(); return; }
        const m = JSON.parse(ev.data) as ServerMsg;
        if (!greeted) {
          greeted = true;
          attempt = 0;
          send({ t: 'resize', ...stageSize() });
          send({ t: activeRef.current ? 'resume' : 'pause' });
        }
        switch (m.t) {
          case 'status': setPhase(m.phase); setMessage(m.message); if (m.phase !== 'ready') setRtt(null); break;
          case 'page': setPage(m); break;
          case 'viewport': viewRef.current = { w: m.w, h: m.h }; setView({ w: m.w, h: m.h }); break;
          case 'dialog': setDialog(m); setPromptText(m.defaultPrompt); break;
          case 'dialogClosed': setDialog(null); break;
          case 'copied': if (m.text) navigator.clipboard?.writeText(m.text).catch(() => {}); break;
          case 'pong': setRtt(Math.round(performance.now() - m.at)); break;
        }
      };
      ws.onclose = (ev) => {
        if (wsRef.current === ws) wsRef.current = null;
        if (closed) return;
        if (ev.code === 4401 || ev.code === 4403 || ev.code === 4000) {
          setPhase('error');
          setMessage(ev.reason || 'Disconnected.');
          return;
        }
        setPhase('lost');
        setMessage('Uplink lost. Reconnecting...');
        retry = setTimeout(connect, RECONNECT_MS[Math.min(attempt++, RECONNECT_MS.length - 1)]);
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      wsRef.current?.close(1000);
      wsRef.current = null;
    };
  }, [send]);

  // Hidden, minimized or covered: pause the stream (the server stops sending frames).
  useEffect(() => { send({ t: active ? 'resume' : 'pause' }); }, [active, send]);

  // Link latency, only while visible and up.
  useEffect(() => {
    if (!active || phase !== 'ready') return;
    const ping = () => send({ t: 'ping', at: performance.now() });
    ping();
    const t = setInterval(ping, 5000);
    return () => clearInterval(t);
  }, [active, phase, send]);

  // Follow the window size (debounced; the window paints its own size per frame while dragging).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => send({ t: 'resize', ...stageSize() }), 140);
    });
    ro.observe(el);
    return () => { ro.disconnect(); if (t) clearTimeout(t); };
  }, [send]);

  // Alt+L: address bar (while this window is in front).
  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'KeyL') {
        e.preventDefault();
        addrRef.current?.focus();
        addrRef.current?.select();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [focused]);

  /* ---------- input ---------- */
  const point = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    // The canvas is drawn at the remote size, anchored top-left.
    return { x: (e.clientX - r.left) * (v.w / Math.max(1, r.width)), y: (e.clientY - r.top) * (v.h / Math.max(1, r.height)) };
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let lastDown = { at: 0, x: 0, y: 0, count: 0 };
    let move: PointerEvent | null = null;
    let raf = 0;
    let wheel = { dx: 0, dy: 0, x: 0, y: 0, mods: 0 };
    let wheelRaf = 0;

    const down = (e: PointerEvent) => {
      e.preventDefault();
      keysRef.current?.focus({ preventScroll: true });
      c.setPointerCapture(e.pointerId);
      const p = point(e);
      const now = performance.now();
      const count = now - lastDown.at < 450 && Math.hypot(p.x - lastDown.x, p.y - lastDown.y) < 6 ? Math.min(3, lastDown.count + 1) : 1;
      lastDown = { at: now, x: p.x, y: p.y, count };
      send({ t: 'mouse', type: 'mousePressed', ...p, button: BUTTON[e.button] ?? 'left', buttons: e.buttons, clickCount: count, modifiers: modifiers(e) });
    };
    const up = (e: PointerEvent) => {
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      send({ t: 'mouse', type: 'mouseReleased', ...point(e), button: BUTTON[e.button] ?? 'left', buttons: e.buttons, clickCount: lastDown.count, modifiers: modifiers(e) });
    };
    const flushMove = () => {
      raf = 0;
      const e = move;
      move = null;
      if (!e) return;
      const button: MouseButton = e.buttons & 1 ? 'left' : e.buttons & 2 ? 'right' : e.buttons & 4 ? 'middle' : 'none';
      send({ t: 'mouse', type: 'mouseMoved', ...point(e), button, buttons: e.buttons, clickCount: 0, modifiers: modifiers(e) });
    };
    const moved = (e: PointerEvent) => { move = e; if (!raf) raf = requestAnimationFrame(flushMove); };
    const flushWheel = () => {
      wheelRaf = 0;
      const w = wheel;
      wheel = { dx: 0, dy: 0, x: w.x, y: w.y, mods: 0 };
      send({ t: 'wheel', x: w.x, y: w.y, dx: w.dx, dy: w.dy, modifiers: w.mods });
    };
    const wheeled = (e: WheelEvent) => {
      e.preventDefault();
      const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? viewRef.current.h : 1;
      const p = point(e);
      wheel = { dx: wheel.dx + e.deltaX * k, dy: wheel.dy + e.deltaY * k, x: p.x, y: p.y, mods: modifiers(e) };
      if (!wheelRaf) wheelRaf = requestAnimationFrame(flushWheel);
    };
    const ctx = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };

    c.addEventListener('pointerdown', down);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointermove', moved);
    c.addEventListener('wheel', wheeled, { passive: false });
    c.addEventListener('contextmenu', ctx);
    return () => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('pointermove', moved);
      c.removeEventListener('wheel', wheeled);
      c.removeEventListener('contextmenu', ctx);
      if (raf) cancelAnimationFrame(raf);
      if (wheelRaf) cancelAnimationFrame(wheelRaf);
    };
  }, [send]);

  /** Keyboard goes to the page while the stage has focus. Ctrl/Cmd+K still reaches COS-9. */
  function onKey(e: RKeyboardEvent<HTMLTextAreaElement>, type: 'down' | 'up') {
    const cmd = e.metaKey || e.ctrlKey;
    if (cmd && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') return;
    if (e.altKey && e.code === 'KeyL') return;
    e.stopPropagation();
    // Let the browser fire copy/cut/paste on the hidden textarea (handled below).
    if (cmd && !e.altKey && /^[cxv]$/i.test(e.key)) return;
    e.preventDefault();
    if (e.key === 'Meta') return;
    const plain = !e.ctrlKey && !e.metaKey;
    const text = type === 'down' && plain ? (e.key === 'Enter' ? '\r' : e.key.length === 1 ? e.key : '') : '';
    send({
      t: 'key',
      type: type === 'up' ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown',
      key: e.key, code: e.code, text, keyCode: e.keyCode,
      modifiers: modifiers(e, !text), location: e.location,
    });
  }

  function navigate(raw: string) {
    setAddr(null);
    send({ t: 'nav', url: toUrl(raw) });
    keysRef.current?.focus({ preventScroll: true });
  }

  const shownUrl = page.url === BROWSER_HOME ? '' : page.url;
  const overlay = phase !== 'ready'
    ? phase === 'connecting' ? 'Contacting remote node...'
      : phase === 'starting' ? message || 'Establishing uplink...'
      : message || (phase === 'stopped' ? 'Remote node powered down.' : 'Uplink failed.')
    : null;

  return (
    <div className="nav-app">
      <div className="nav-bar">
        <button className="nav-btn" onClick={() => send({ t: 'back' })} disabled={!page.canBack} aria-label="Back" title="Back">‹</button>
        <button className="nav-btn" onClick={() => send({ t: 'forward' })} disabled={!page.canForward} aria-label="Forward" title="Forward">›</button>
        <button className="nav-btn" onClick={() => send({ t: page.loading ? 'stop' : 'reload' })} aria-label={page.loading ? 'Stop' : 'Reload'} title={page.loading ? 'Stop' : 'Reload'}>
          {page.loading ? '×' : '⟳'}
        </button>
        <button className="nav-btn" onClick={() => navigate(BROWSER_HOME)} aria-label="Home" title="Home">⌂</button>
        <form className="nav-addr" onSubmit={(e) => { e.preventDefault(); navigate(addr ?? shownUrl); }}>
          <input
            ref={addrRef}
            value={addr ?? shownUrl}
            placeholder="Search or enter address"
            spellCheck={false}
            autoComplete="off"
            onFocus={(e) => { setAddr(shownUrl); e.target.select(); selectOnUp.current = true; }}
            // Chrome's mouseup after a focusing click would collapse the selection; keep it.
            onMouseUp={(e) => { if (selectOnUp.current) { e.preventDefault(); selectOnUp.current = false; } }}
            onBlur={() => setAddr(null)}
            onChange={(e) => setAddr(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setAddr(null); keysRef.current?.focus({ preventScroll: true }); }
            }}
            aria-label="Address"
          />
        </form>
      </div>
      <div className="nav-stage" ref={stageRef}>
        {page.loading && phase === 'ready' && <div className="nav-loading" />}
        <canvas ref={canvasRef} className="nav-canvas" style={view ? { width: view.w, height: view.h } : undefined} />
        <textarea
          ref={keysRef}
          className="nav-keys"
          aria-label="Page keyboard input"
          onKeyDown={(e) => onKey(e, 'down')}
          onKeyUp={(e) => onKey(e, 'up')}
          onCopy={(e) => { e.preventDefault(); send({ t: 'copy' }); }}
          onCut={(e) => {
            e.preventDefault();
            send({ t: 'copy' });
            send({ t: 'key', type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', text: '', keyCode: 8, modifiers: 0, location: 0 });
            send({ t: 'key', type: 'keyUp', key: 'Backspace', code: 'Backspace', text: '', keyCode: 8, modifiers: 0, location: 0 });
          }}
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            if (text) send({ t: 'insert', text });
          }}
        />
        {overlay && (
          <div className="nav-overlay">
            <div className="nav-overlay-box">
              <p>{overlay}{(phase === 'starting' || phase === 'connecting' || phase === 'lost') && <span className="cursor" />}</p>
              {(phase === 'stopped' || phase === 'error') && <button className="cos-btn" onClick={() => send({ t: 'resume' })}>Reconnect</button>}
            </div>
          </div>
        )}
        {dialog && (
          <div className="nav-overlay">
            <form
              className="nav-dialog"
              onSubmit={(e) => { e.preventDefault(); send({ t: 'dialog', accept: true, text: promptText }); setDialog(null); }}
            >
              <p className="nav-dialog-title">{dialog.kind === 'alert' ? 'The page says' : dialog.kind === 'confirm' ? 'The page asks' : 'The page asks for input'}</p>
              <p className="nav-dialog-msg">{dialog.message}</p>
              {dialog.kind === 'prompt' && <input autoFocus value={promptText} onChange={(e) => setPromptText(e.target.value)} />}
              <div className="nav-dialog-actions">
                {dialog.kind !== 'alert' && (
                  <button type="button" className="cos-btn" onClick={() => { send({ t: 'dialog', accept: false, text: '' }); setDialog(null); }}>Cancel</button>
                )}
                <button type="submit" className="cos-btn" autoFocus={dialog.kind !== 'prompt'}>OK</button>
              </div>
            </form>
          </div>
        )}
      </div>
      <div className="nav-status">
        <span className="nav-title">{phase === 'ready' ? page.title || shownUrl || 'COSMOS Navigator' : 'OFFLINE'}</span>
        <span className="nav-link">
          {phase === 'ready' ? `LINK ${rtt === null ? '...' : `${rtt} ms`}` : phase.toUpperCase()}
          {view && phase === 'ready' ? ` · ${view.w}×${view.h}` : ''}
        </span>
      </div>
    </div>
  );
}
