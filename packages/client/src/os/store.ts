import { useSyncExternalStore } from 'react';
import {
  APP_IDS, DEFAULT_OS_CONFIG, DEFAULT_OS_STATE, FEATURE_FLAGS, appAvailable, isStoreApp, reconcileApps, sanitizeOsState,
  type AppId, type Features, type OsConfig, type OsState, type Rect, type StoreAppId, type WindowState,
} from '@enterprise/shared';

/* ---------- Minimal external store ---------- */

export interface Store<T> {
  get(): T;
  set(next: T | ((s: T) => T)): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      const n = typeof next === 'function' ? (next as (s: T) => T)(state) : next;
      if (Object.is(n, state)) return;
      state = n;
      subs.forEach((f) => f());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/** Subscribe to a slice. The selector must return a primitive or a stable reference. */
export function useStore<T, S>(store: Store<T>, selector: (s: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}

/* ---------- OS state (persisted per user) ---------- */

export const os = createStore<OsState>(structuredClone(DEFAULT_OS_STATE));

/** Settings pages; the sidebar order lives in settings/Settings.tsx. */
export type SettingsSection = 'appearance' | 'system' | 'account' | 'about';

/** Transient UI state (never persisted). */
export interface Ui {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  settingsSection: SettingsSection;
  selectedIcon: AppId | null;
}
export interface MenuItem { label: string; action: () => void; disabled?: boolean; separatorBefore?: boolean }
export const ui = createStore<Ui>({ menu: null, settingsSection: 'appearance', selectedIcon: null });
export const selectIcon = (id: AppId | null) => { if (ui.get().selectedIcon !== id) ui.set((u) => ({ ...u, selectedIcon: id })); };

/** Server feature flags (from /api/me). Apps behind a flag (APP_CATALOG) stay hidden until it's on. */
export const features = createStore<Features>(Object.fromEntries(FEATURE_FLAGS.map((f) => [f, false])) as Features);

/** COS-9 settings from .env (GET /api/config): boot behaviour and apps switched off. */
export const osConfig = createStore<OsConfig>(structuredClone(DEFAULT_OS_CONFIG));
/** Switched off in .env (APP_<ID>=off): hidden everywhere, CosmoStore included. */
export const isSwitchedOff = (id: AppId) => osConfig.get().appsOff.includes(id);

export const isAvailable = (id: AppId) => appAvailable(id, features.get(), os.get().installed, osConfig.get().appsOff);
/** Reactive availability check for components. */
export function useAvailable(): (id: AppId) => boolean {
  const f = useStore(features, (x) => x);
  const installed = useStore(os, (s) => s.installed);
  const off = useStore(osConfig, (c) => c.appsOff);
  return (id) => appAvailable(id, f, installed, off);
}

/**
 * Fit the desktop to what's available now (after a flag flips or an app is
 * installed or removed): missing apps give up their icon, pin and window,
 * new ones take the next free cell.
 */
export function reconcileDesktop() {
  os.set((s) => reconcileApps(s, APP_IDS.filter((id) => appAvailable(id, features.get(), s.installed, osConfig.get().appsOff)), iconGrid().rows));
}

/** Add or remove a store app, then refit the desktop. Only CosmoStore calls these. */
export function setInstalled(id: StoreAppId, on: boolean) {
  os.set((s) => {
    const has = s.installed.includes(id);
    if (has === on) return s;
    // A fresh install lands on the desktop even if it was taken off before.
    return on
      ? { ...s, installed: [...s.installed, id], offDesk: s.offDesk.filter((x) => x !== id) }
      : { ...s, installed: s.installed.filter((x) => x !== id) };
  });
  reconcileDesktop();
}

/** Put an app's icon on the desktop (first free cell) or take it off. */
export function setOnDesk(id: AppId, on: boolean) {
  os.set((s) => {
    const off = s.offDesk.includes(id);
    if (off !== on) return s;
    return { ...s, offDesk: on ? s.offDesk.filter((x) => x !== id) : [...s.offDesk, id] };
  });
  reconcileDesktop();
}

/** Game clock shared by the bar (fed by /api/me and the Enterprise app's polling). */
export interface GameClock { active: boolean; foundedAt: number; timeScale: number; offset: number }
export const gameClock = createStore<GameClock>({ active: false, foundedAt: 0, timeScale: 1, offset: 0 });

export function setGameClock(info: { company: { foundedAt: number } | null; timeScale: number; serverNow: number }) {
  const next: GameClock = info.company
    ? { active: true, foundedAt: info.company.foundedAt, timeScale: info.timeScale, offset: info.serverNow - Date.now() }
    : { active: false, foundedAt: 0, timeScale: info.timeScale, offset: 0 };
  const cur = gameClock.get();
  // Ignore tiny offset jitter so the bar doesn't re-render on every poll.
  if (cur.active === next.active && cur.foundedAt === next.foundedAt && cur.timeScale === next.timeScale && Math.abs(cur.offset - next.offset) < 1500) return;
  gameClock.set(next);
}

/* ---------- Persistence ---------- */

/** Look-and-feel cache so the boot and login screens match before we know who you are. */
const LOOK_KEY = 'cos9.look';
export function cachedLook(): Pick<OsState, 'theme' | 'uiScale' | 'wallpaper'> {
  try {
    const s = sanitizeOsState({ ...JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}'), windows: {} });
    return { theme: s.theme, uiScale: s.uiScale, wallpaper: s.wallpaper === 'custom' ? 'horizon' : s.wallpaper };
  } catch {
    return { theme: 'default', uiScale: 1, wallpaper: 'horizon' };
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let persisting = false;
let lastSaved = '';

async function putState(state: OsState, keepalive = false) {
  const body = JSON.stringify({ state });
  if (body === lastSaved) return;
  lastSaved = body;
  await fetch('/api/os/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive, credentials: 'same-origin' });
}

/** Save now. Awaited by "exit confirm" and logout so nothing is lost. */
export async function flushOsState() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (persisting) await putState(os.get()).catch(() => {});
}

/** Start saving every change (debounced) for the signed-in user. */
export function startPersistence(initial: OsState) {
  lastSaved = JSON.stringify({ state: initial });
  os.set(initial);
  persisting = true;
  localStorage.setItem(LOOK_KEY, JSON.stringify({ theme: initial.theme, uiScale: initial.uiScale, wallpaper: initial.wallpaper }));
}

export function stopPersistence() {
  persisting = false;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
}

os.subscribe(() => {
  if (!persisting) return;
  const s = os.get();
  localStorage.setItem(LOOK_KEY, JSON.stringify({ theme: s.theme, uiScale: s.uiScale, wallpaper: s.wallpaper }));
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; putState(os.get()).catch(() => {}); }, 700);
});

// Last-chance save when the tab goes away.
addEventListener('pagehide', () => { if (persisting && saveTimer) putState(os.get(), true).catch(() => {}); });

/* ---------- Window actions ---------- */

const BAR_REM = 3;
export const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 13;
export const deskSize = () => ({ w: innerWidth, h: innerHeight - BAR_REM * remPx() });

export interface AppSizing { defaultSize: { w: number; h: number }; minSize: { w: number; h: number } }
const sizing: Partial<Record<AppId, AppSizing>> = {};
export const registerSizing = (id: AppId, s: AppSizing) => { sizing[id] = s; };
export const minSize = (id: AppId) => sizing[id]?.minSize ?? { w: 320, h: 220 };

function defaultRect(id: AppId): Rect {
  const d = deskSize();
  const want = sizing[id]?.defaultSize ?? { w: 800, h: 560 };
  const w = Math.min(want.w, d.w - 40);
  const h = Math.min(want.h, d.h - 40);
  const cascade = (APP_IDS.indexOf(id) % 4) * 28;
  return { x: Math.max(0, Math.round((d.w - w) / 2) + cascade - 28), y: Math.max(0, Math.round((d.h - h) / 3) + cascade), w, h };
}

/**
 * Fit a remembered rect to the current screen when restoring it. It keeps its
 * exact spot while at least half of it is on screen (and its title bar is
 * reachable); otherwise, e.g. a rect saved on a larger monitor, it is shrunk to
 * the desk if needed and slid fully into view.
 */
export function fitRect(id: AppId, r: Rect | null): Rect {
  if (!r) return defaultRect(id);
  const d = deskSize();
  const min = minSize(id);
  const w = Math.max(min.w, Math.min(r.w, d.w));
  const h = Math.max(min.h, Math.min(r.h, d.h));
  const visW = Math.min(r.x + w, d.w) - Math.max(r.x, 0);
  const visH = Math.min(r.y + h, d.h) - Math.max(r.y, 0);
  const titleOk = r.y >= 0 && r.y <= d.h - 2 * remPx();
  if (titleOk && visW >= w / 2 && visH >= h / 2) return { x: r.x, y: r.y, w, h };
  return { x: Math.max(0, Math.min(r.x, d.w - w)), y: Math.max(0, Math.min(r.y, d.h - h)), w, h };
}

const win = (s: OsState, id: AppId): WindowState => s.windows[id] ?? { rect: null, open: false, minimized: false, maximized: false };
const patchWin = (s: OsState, id: AppId, patch: Partial<WindowState>): OsState =>
  ({ ...s, windows: { ...s.windows, [id]: { ...win(s, id), ...patch } } });
const toTop = (z: AppId[], id: AppId) => [...z.filter((x) => x !== id), id];

export function openApp(id: AppId) {
  if (!isAvailable(id)) return;
  os.set((s) => {
    const w = win(s, id);
    return { ...patchWin(s, id, { open: true, minimized: false, rect: fitRect(id, w.rect) }), zOrder: toTop(s.zOrder, id) };
  });
}

export function focusApp(id: AppId) {
  os.set((s) => {
    const w = win(s, id);
    if (s.zOrder[s.zOrder.length - 1] === id && !w.minimized) return s;
    return { ...patchWin(s, id, { minimized: false }), zOrder: toTop(s.zOrder, id) };
  });
}

const closeHooks: Partial<Record<AppId, () => void>> = {};
export const onAppClose = (id: AppId, fn: () => void) => { closeHooks[id] = fn; };

export function closeApp(id: AppId) {
  closeHooks[id]?.();
  os.set((s) => ({ ...patchWin(s, id, { open: false, minimized: false }), zOrder: s.zOrder.filter((x) => x !== id) }));
}

export function minimizeApp(id: AppId) {
  os.set((s) => patchWin(s, id, { minimized: true }));
}

export function toggleMaximize(id: AppId) {
  os.set((s) => ({ ...patchWin(s, id, { maximized: !win(s, id).maximized, minimized: false }), zOrder: toTop(s.zOrder, id) }));
}

export function setRect(id: AppId, rect: Rect) {
  os.set((s) => patchWin(s, id, { rect }));
}

/** Bar click: open, focus, or minimize if it's already the focused window. */
export function toggleFromBar(id: AppId) {
  const s = os.get();
  const w = win(s, id);
  if (!w.open) return openApp(id);
  if (w.minimized) return focusApp(id);
  if (topVisible(s) === id) return minimizeApp(id);
  focusApp(id);
}

/** The focused window: highest in z-order that is open and not minimized. */
export function topVisible(s: OsState): AppId | null {
  for (let i = s.zOrder.length - 1; i >= 0; i--) {
    const id = s.zOrder[i]!;
    const w = s.windows[id];
    if (w?.open && !w.minimized) return id;
  }
  return null;
}

export const pinApp = (id: AppId) => os.set((s) => (s.pinned.includes(id) ? s : { ...s, pinned: [...s.pinned, id] }));
export const unpinApp = (id: AppId) => os.set((s) => ({ ...s, pinned: s.pinned.filter((x) => x !== id) }));
export const setPinned = (pinned: AppId[]) => os.set((s) => ({ ...s, pinned }));

/** Desktop icon grid, in rem (so UI scale applies). Must match --icon-cell in themes.css. */
export const ICON_PAD_REM = 0.75;
export const ICON_CELL_REM = 6.5;
/** How many icon cells fit on the desk right now. */
export function iconGrid() {
  const rem = remPx();
  const cell = ICON_CELL_REM * rem;
  const pad = ICON_PAD_REM * rem;
  const d = deskSize();
  return {
    cell, pad,
    cols: Math.max(1, Math.floor((d.w - pad) / cell)),
    rows: Math.max(1, Math.floor((d.h - pad) / cell)),
  };
}

export function moveIcon(id: AppId, col: number, row: number) {
  os.set((s) => {
    const icons = { ...s.icons };
    const from = icons[id];
    if (!from) return s;
    // Only icons on the desk count: a switched-off app holds no cell.
    const other = APP_IDS.find((o) => o !== id && isAvailable(o) && icons[o]?.col === col && icons[o]?.row === row);
    if (other) icons[other] = { ...from }; // swap into the vacated cell
    icons[id] = { col, row };
    return { ...s, icons };
  });
}

export function openMenu(x: number, y: number, items: MenuItem[]) {
  ui.set((u) => ({ ...u, menu: { x, y, items } }));
}
export const closeMenu = () => { if (ui.get().menu) ui.set((u) => ({ ...u, menu: null })); };

/** Registered by the Enterprise app so Esc / Ctrl+K can focus its prompt. */
export const promptFocus: { current: (() => void) | null } = { current: null };

/* Dev-only render counters, used to verify that drags cause no React renders. */
export function countRender(name: string) {
  if (!import.meta.env.DEV) return;
  const w = window as unknown as { __renders?: Record<string, number> };
  (w.__renders ??= {})[name] = (w.__renders[name] ?? 0) + 1;
}
