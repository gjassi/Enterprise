import { useCallback, useEffect, useMemo, useState } from 'react';
import { APP_IDS, DEFAULT_OS_CONFIG, DEFAULT_OS_STATE, FEATURE_FLAGS, sanitizeOsState, type Features, type OsConfig, type OsState } from '@enterprise/shared';
import { Login } from '../enterprise/Login';
import { Boot } from './Boot';
import { Desktop, Wallpaper } from './Desktop';
import { SessionContext, type Session } from './session';
import {
  cachedLook, features, fitRect, flushOsState, gameClock, os, osConfig, reconcileDesktop, setGameClock, startPersistence, stopPersistence, useStore,
} from './store';
import { enterFullscreen, exitFullscreen, useDocumentVisible } from './fullscreen';
import { PoweredOff, type PowerOff } from './PoweredOff';
import { loadShutdownPrefs } from './power';
import type { DevShutdownResult } from '@enterprise/shared';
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
  features?: Partial<Features>;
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

/** COS-9 settings from .env. Unreachable server: the defaults. */
async function fetchConfig(): Promise<OsConfig> {
  try {
    const r = await fetch('/api/config', { credentials: 'same-origin' });
    return r.ok ? await r.json() : structuredClone(DEFAULT_OS_CONFIG);
  } catch {
    return structuredClone(DEFAULT_OS_CONFIG);
  }
}

/** Fetch and apply the settings; an app switched on or off refits the desktop. */
async function loadConfig(): Promise<OsConfig> {
  const next = await fetchConfig();
  const prev = osConfig.get();
  osConfig.set(next);
  if (prev.appsOff.join() !== next.appsOff.join()) reconcileDesktop();
  return next;
}

/** Full screen, unless BOOT_FULLSCREEN=off. Call from a key or click handler. */
const fullscreenForBoot = () => { if (osConfig.get().boot.fullscreen) enterFullscreen().catch(() => {}); };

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
  features.set(Object.fromEntries(FEATURE_FLAGS.map((f) => [f, !!who.features?.[f]])) as Features);
  reconcileDesktop();
}

// Before anyone signs in, use the last look this browser saw.
os.set({ ...os.get(), ...cachedLook() });

/** loading: a page load checking the session (no boot; that's for signing in and Reboot). */
type Phase = 'loading' | 'boot' | 'locked' | 'desktop' | 'off';

export function Cos9() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  /** After Shut down: what it stopped. */
  const [off, setOff] = useState<PowerOff | null>(null);

  // Theme and UI scale are applied at the root so every app inherits them.
  const theme = useStore(os, (s) => s.theme);
  const uiScale = useStore(os, (s) => s.uiScale);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.fontSize = `${13 * uiScale}px`;
  }, [theme, uiScale]);

  /** Load the user's desktop; false if not signed in. */
  const enterDesktop = useCallback(async (): Promise<boolean> => {
    const [who, state] = await Promise.all([fetchMe(), fetchOsState()]);
    if (!who) { setMe(null); return false; }
    // Persist from what the server has, then apply the flag cleanup as a change so it's saved right away.
    startPersistence(fitWindows(state));
    applyFeatures(who);
    setGameClock(who);
    setMe(who);
    return true;
  }, []);

  // After sign-in or Reboot, the session check runs during the boot animation.
  const checkSession = useCallback(() => {
    fetchMe()
      .then((who) => { if (who) void enterDesktop(); else setMe(null); })
      .catch(() => setMe(null));
  }, [enterDesktop]);

  // A page load skips the boot (unless BOOT_ON_RELOAD=on): straight to the desktop if signed in, else the sign-in.
  useEffect(() => {
    let live = true;
    loadConfig()
      .then((c) => {
        if (!live) return;
        if (c.boot.onReload) { setPhase('boot'); checkSession(); return; }
        return enterDesktop().then((ok) => { if (live) setPhase(ok ? 'desktop' : 'locked'); });
      })
      .catch(() => { if (live) { setMe(null); setPhase('locked'); } });
    return () => { live = false; };
  }, [enterDesktop, checkSession]);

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
    fullscreenForBoot();
    cancelDownloads();
    await flushNotes();
    await flushOsState();
    stopPersistence();
    await loadConfig(); // .env edits apply on Reboot
    setMe(undefined);
    setPhase('boot');
    checkSession();
  }, [checkSession]);

  const shutdown = useCallback(async () => {
    const dev = me?.devTools ? loadShutdownPrefs() : null;
    cancelDownloads();
    await flushNotes();
    await flushOsState();
    stopPersistence();
    // The whole screen collapses like a CRT switching off (class on the React root, so nothing remounts).
    const root = document.getElementById('root');
    root?.classList.add('cos-halting');
    const result: PowerOff = { steps: [], serversStopping: false, containers: false, docker: false, error: '' };
    if (dev && (dev.servers || dev.containers || dev.docker)) {
      try {
        const r = await fetch('/api/dev/shutdown', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dev) });
        const j = await r.json();
        if (r.ok) Object.assign(result, j as DevShutdownResult, { containers: dev.containers, docker: dev.docker });
        else result.error = `Could not stop the dev processes: ${j.error ?? r.status}`;
      } catch {
        result.error = 'Could not reach the server to stop the dev processes.';
      }
    }
    await new Promise((r) => setTimeout(r, 700)); // the CRT collapse
    exitFullscreen().catch(() => {});
    setOff(result);
    root?.classList.remove('cos-halting');
    setPhase('off');
  }, [me]);

  /** From the powered-off screen: boot as on Reboot. */
  const powerOn = useCallback(() => {
    fullscreenForBoot();
    setOff(null);
    setMe(undefined);
    setPhase('boot');
    void loadConfig().finally(checkSession);
  }, [checkSession]);

  const session: Session | null = useMemo(() => (me ? { email: me.user.email, devTools: me.devTools, logout, reboot, shutdown } : null), [me, logout, reboot, shutdown]);

  if (phase === 'off' && off) return <PoweredOff off={off} onPowerOn={powerOn} />;

  if (phase === 'loading') return <div style={{ position: 'fixed', inset: 0, background: '#000' }} onContextMenu={(e) => e.preventDefault()} />;
  if (phase === 'boot') return <Boot config={osConfig.get().boot} ready={me !== undefined} operator={me === undefined ? undefined : me?.user.email ?? null} onDone={onBootDone} />;

  if (phase === 'locked' || !session) {
    return (
      <LockScreen
        onAuthed={() => {
          // Signing in reboots into the desktop, full screen. The sign-in click or Enter still
          // counts as the user's gesture here (browsers allow a few seconds), so full screen is allowed.
          fullscreenForBoot();
          setMe(undefined);
          if (osConfig.get().boot.onSignIn) { setPhase('boot'); checkSession(); return; }
          // BOOT_ON_SIGN_IN=off: straight in.
          setPhase('loading');
          enterDesktop()
            .then((ok) => setPhase(ok ? 'desktop' : 'locked'))
            .catch(() => { setMe(null); setPhase('locked'); });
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
    const tick = () => Promise.all([fetchMe(), loadConfig()]).then(([who]) => {
      if (stop) return;
      if (!who) return onExpired();
      setGameClock(who);
      // A flag flipped while signed in (API restarted with a different .env): adjust the desktop now.
      if (FEATURE_FLAGS.some((f) => !!who.features?.[f] !== features.get()[f])) applyFeatures(who);
    }).catch(() => {});
    tick();
    const t = setInterval(tick, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [visible, onExpired]);
  return null;
}
