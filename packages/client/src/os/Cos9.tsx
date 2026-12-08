import { useCallback, useEffect, useMemo, useState } from 'react';
import { APP_IDS, DEFAULT_OS_STATE, sanitizeOsState, type OsState } from '@enterprise/shared';
import { Login } from '../enterprise/Login';
import { Boot } from './Boot';
import { Desktop, Wallpaper } from './Desktop';
import { SessionContext, type Session } from './session';
import {
  cachedLook, features, fitRect, flushOsState, gameClock, os, reconcileDesktop, setGameClock, startPersistence, stopPersistence, useStore,
} from './store';
import { enterFullscreen, useDocumentVisible } from './fullscreen';
import './apps';
import { wallet } from '../wallet/store';
import { cancelAll as cancelDownloads } from '../cosmostore/installer';
import { flushNotes, resetNotes } from '../notes/store';
import { resetCustoms } from '../customs/store';

export interface Me {
  user: { email: string };
  company: { name: string; foundedAt: number } | null;
  timeScale: number;
  serverNow: number;
  devTools: boolean;
  features?: { browser: boolean };
}

async function fetchMe(): Promise<Me | null> {
  const r = await fetch('/api/me', { credentials: 'same-origin' });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`/api/me ${r.status}`);
  return r.json();
}

async function fetchOsState(): Promise<OsState> {
  const r = await fetch('/api/os/state', { credentials: 'same-origin' });
  if (!r.ok) return structuredClone(DEFAULT_OS_STATE);
  return sanitizeOsState((await r.json()).state);
}

/** Restore windows on this screen size (remembered rects may come from a bigger monitor). */
function fitWindows(s: OsState): OsState {
  const windows = { ...s.windows };
  for (const id of APP_IDS) {
    const w = windows[id];
    if (w?.open) windows[id] = { ...w, rect: fitRect(id, w.rect) };
  }
  return { ...s, windows };
}

/**
 * Apply the server's feature flags: switched-off apps give up their icon cell,
 * pin and open window; returning ones take the next free cell.
 */
function applyFeatures(who: Me) {
  features.set({ browser: !!who.features?.browser });
  reconcileDesktop();
}

// Before anyone signs in, use the last look this browser saw.
os.set({ ...os.get(), ...cachedLook() });

type Phase = 'boot' | 'locked' | 'desktop';

export function Cos9() {
  const [phase, setPhase] = useState<Phase>('boot');
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  // Theme and UI scale are applied at the root so every app inherits them.
  const theme = useStore(os, (s) => s.theme);
  const uiScale = useStore(os, (s) => s.uiScale);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.fontSize = `${13 * uiScale}px`;
  }, [theme, uiScale]);

  const enterDesktop = useCallback(async () => {
    const [who, state] = await Promise.all([fetchMe(), fetchOsState()]);
    if (!who) return setMe(null);
    // Persist from what the server has, then apply the flag cleanup as a change so it's saved right away.
    startPersistence(fitWindows(state));
    applyFeatures(who);
    setGameClock(who);
    setMe(who);
  }, []);

  // Session check runs during the boot animation.
  const checkSession = useCallback(() => {
    fetchMe()
      .then((who) => (who ? enterDesktop() : setMe(null)))
      .catch(() => setMe(null));
  }, [enterDesktop]);
  useEffect(checkSession, [checkSession]);

  const onBootDone = useCallback(() => setPhase(me ? 'desktop' : 'locked'), [me]);

  const logout = useCallback(async () => {
    await flushNotes();
    await flushOsState();
    stopPersistence();
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
    os.set({ ...structuredClone(DEFAULT_OS_STATE), ...cachedLook() });
    gameClock.set({ active: false, foundedAt: 0, timeScale: 1, offset: 0 });
    wallet.set({ view: null, error: '' });
    cancelDownloads();
    resetNotes();
    resetCustoms();
    setMe(null);
    setPhase('locked');
  }, []);

  const reboot = useCallback(async () => {
    // Go full screen before the boot sequence starts: this runs in the Reboot click, which browsers require.
    enterFullscreen().catch(() => {});
    cancelDownloads();
    await flushNotes();
    await flushOsState();
    stopPersistence();
    setMe(undefined);
    setPhase('boot');
    checkSession();
  }, [checkSession]);

  const session: Session | null = useMemo(() => (me ? { email: me.user.email, devTools: me.devTools, logout, reboot } : null), [me, logout, reboot]);

  if (phase === 'boot') return <Boot ready={me !== undefined} operator={me === undefined ? undefined : me?.user.email ?? null} onDone={onBootDone} />;

  if (phase === 'locked' || !session) {
    return (
      <LockScreen
        onAuthed={() => {
          // Signing in reboots into the desktop, full screen. The sign-in click or Enter still
          // counts as the user's gesture here (browsers allow a few seconds), so full screen is allowed.
          enterFullscreen().catch(() => {});
          setMe(undefined);
          setPhase('boot');
          checkSession();
        }}
      />
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <SessionWatch onExpired={logout} />
      <Desktop />
    </SessionContext.Provider>
  );
}

/**
 * Login lockdown: the Enterprise sign-in fills the screen as a maximized
 * window with no controls. No icons, bar or menus until you're in.
 */
function LockScreen({ onAuthed }: { onAuthed: () => void }) {
  return (
    <div className="cos locked" onContextMenu={(e) => e.preventDefault()}>
      <Wallpaper />
      <div className="cos-desk">
        <div className="cos-window focused locked" role="dialog" aria-label="Enterprise Terminal sign in">
          <div className="cos-window-body">
            <Login onAuthed={onAuthed} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Keeps the bar clock honest and notices an expired session. Light: one small
 * request a minute, paused while the tab is hidden.
 */
function SessionWatch({ onExpired }: { onExpired: () => void }) {
  const visible = useDocumentVisible();
  useEffect(() => {
    if (!visible) return;
    let stop = false;
    const tick = () => fetchMe().then((who) => {
      if (stop) return;
      if (!who) return onExpired();
      setGameClock(who);
      // A flag flipped while signed in (API restarted with a different .env): adjust the desktop now.
      if (!!who.features?.browser !== features.get().browser) applyFeatures(who);
    }).catch(() => {});
    tick();
    const t = setInterval(tick, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [visible, onExpired]);
  return null;
}
