/**
 * COS-9 desktop state. Stored per user on the server, validated on both sides
 * with sanitizeOsState so a bad or stale payload can never break the desktop.
 */

/** Server switches (sent in /api/me as `features`). An app behind one is hidden until it's on. */
export const FEATURE_FLAGS = ['browser', 'devTools'] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export type Features = Record<FeatureFlag, boolean>;

interface CatalogEntry {
  /** builtin: always there. store: absent until installed from CosmoStore, and removable there. */
  source: 'builtin' | 'store';
  /** Server switch the app needs, if any. */
  flag?: FeatureFlag;
}

/**
 * Every COS-9 app, in desktop order (windows' DOM order, new icons' placement).
 * The server only needs to know what exists; everything the desktop shows
 * (title, icon, window sizes, store listing, the component) is in the app's
 * client manifest, `packages/client/src/<app>/manifest.tsx`.
 */
export const APP_CATALOG = {
  enterprise: { source: 'builtin' },
  settings: { source: 'builtin' },
  store: { source: 'builtin' },
  drydock: { source: 'builtin' },
  browser: { source: 'builtin', flag: 'browser' },
  wallet: { source: 'store' },
  comet: { source: 'store' },
  notes: { source: 'store' },
  customs: { source: 'store' },
  static: { source: 'store' },
  nebula: { source: 'store' },
  calendar: { source: 'builtin' },
  halting: { source: 'store' },
  calculator: { source: 'store' },
  automaton: { source: 'builtin', flag: 'devTools' },
} as const satisfies Record<string, CatalogEntry>;

type Catalog = typeof APP_CATALOG;
export type AppId = keyof Catalog;
export type StoreAppId = { [K in AppId]: Catalog[K]['source'] extends 'store' ? K : never }[AppId];

export const APP_IDS = Object.keys(APP_CATALOG) as readonly AppId[];
/** Store apps in catalogue order (the order CosmoStore lists them). */
export const STORE_APPS = APP_IDS.filter((id): id is StoreAppId => APP_CATALOG[id].source === 'store');
export const isStoreApp = (id: AppId): id is StoreAppId => APP_CATALOG[id].source === 'store';

/**
 * An app is on the desktop when it isn't switched off (APP_<ID>=off in .env), its
 * flag (if any) is on and, for a store app, it's installed.
 */
export function appAvailable(id: AppId, features: Features, installed: readonly StoreAppId[], off: readonly AppId[] = []): boolean {
  const entry: CatalogEntry = APP_CATALOG[id];
  return !off.includes(id) && (!entry.flag || features[entry.flag]) && (!isStoreApp(id) || installed.includes(id));
}

export const THEMES = ['default', 'beige', 'scifi', 'amber', 'ice'] as const;
export type ThemeId = (typeof THEMES)[number];
export const THEME_NAMES: Record<ThemeId, string> = {
  default: 'Default',
  beige: 'Beige/Grey 90s',
  scifi: 'Dark Sci-fi',
  amber: 'Amber Phosphor',
  ice: 'Ice Terminal',
};

/** UI scale presets: the only text-size control, for COS-9 and every app. */
export const UI_SCALES = [0.85, 1, 1.15, 1.3, 1.5] as const;

export const BUILTIN_WALLPAPERS = ['horizon', 'grid', 'dots', 'bands', 'aurora', 'scanlines', 'remnant', 'giant', 'warp', 'dyson', 'blackhole'] as const;
export type WallpaperId = (typeof BUILTIN_WALLPAPERS)[number] | 'custom';
export const WALLPAPER_NAMES: Record<(typeof BUILTIN_WALLPAPERS)[number], string> = {
  horizon: 'Horizon',
  grid: 'Neon Grid',
  dots: 'Halftone',
  bands: 'Chroma Bands',
  aurora: 'Aurora',
  scanlines: 'Scanlines',
  remnant: 'Remnant',
  giant: 'Ringed Giant',
  warp: 'Warp Lane',
  dyson: 'Dyson Swarm',
  blackhole: 'Event Horizon',
};

export const WALLPAPER_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const WALLPAPER_MAX_BYTES = 4 * 1024 * 1024;

export interface Rect { x: number; y: number; w: number; h: number }
export interface WindowState {
  /** null until the window has been opened once; the client picks a default. */
  rect: Rect | null;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
}

export interface IconPos { col: number; row: number }

export interface OsState {
  version: 1;
  theme: ThemeId;
  uiScale: number;
  wallpaper: WallpaperId;
  /** Server-set timestamp of the uploaded wallpaper (cache-busting), or null. */
  wallpaperAt: number | null;
  /** Desktop grid cell per app. An app with no entry has no icon (switched off, or not placed yet). */
  icons: Partial<Record<AppId, IconPos>>;
  pinned: AppId[];
  windows: Partial<Record<AppId, WindowState>>;
  /** Window stacking order, bottom to top. */
  zOrder: AppId[];
  /** Store apps the user has installed, in install order. */
  installed: StoreAppId[];
  /** Apps the user took off the desktop: they keep no icon until added back. */
  offDesk: AppId[];
}

export const DEFAULT_OS_STATE: OsState = {
  version: 1,
  theme: 'default',
  uiScale: 1,
  wallpaper: 'horizon',
  wallpaperAt: null,
  icons: { enterprise: { col: 0, row: 0 }, settings: { col: 0, row: 1 }, store: { col: 0, row: 2 } },
  pinned: ['enterprise', 'settings'],
  windows: { enterprise: { rect: null, open: true, minimized: false, maximized: false } },
  zOrder: ['enterprise'],
  installed: [],
  offDesk: [],
};

/** Max serialized size accepted by the server. */
export const OS_STATE_MAX_BYTES = 32 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const isApp = (v: unknown): v is AppId => typeof v === 'string' && (APP_IDS as readonly string[]).includes(v);
const uniqApps = (v: unknown): AppId[] => (Array.isArray(v) ? [...new Set(v.filter(isApp))] : []);

function sanitizeRect(v: unknown): Rect | null {
  if (!isObj(v)) return null;
  return {
    x: num(v.x, -5000, 20000, 40),
    y: num(v.y, 0, 20000, 40),
    w: num(v.w, 240, 20000, 800),
    h: num(v.h, 160, 20000, 560),
  };
}

export function sanitizeOsState(input: unknown): OsState {
  const d = DEFAULT_OS_STATE;
  if (!isObj(input)) return structuredClone(d);
  const theme = (THEMES as readonly string[]).includes(input.theme as string) ? (input.theme as ThemeId) : d.theme;
  const uiScale = (UI_SCALES as readonly number[]).includes(input.uiScale as number) ? (input.uiScale as number) : d.uiScale;
  const wallpaper: WallpaperId =
    input.wallpaper === 'custom' || (BUILTIN_WALLPAPERS as readonly string[]).includes(input.wallpaper as string)
      ? (input.wallpaper as WallpaperId) : d.wallpaper;
  const wallpaperAt = typeof input.wallpaperAt === 'number' && Number.isFinite(input.wallpaperAt) ? input.wallpaperAt : null;

  // Keep only valid cells; if two apps claim one cell the first keeps it and the other is left unplaced.
  let icons: OsState['icons'] = {};
  if (isObj(input.icons)) {
    const taken = new Set<string>();
    for (const id of APP_IDS) {
      const p = input.icons[id];
      if (!isObj(p)) continue;
      const pos = { col: num(p.col, 0, 63, 0), row: num(p.row, 0, 63, 0) };
      const key = `${pos.col},${pos.row}`;
      if (taken.has(key)) continue;
      taken.add(key);
      icons[id] = pos;
    }
  } else {
    icons = structuredClone(d.icons);
  }

  const windows: OsState['windows'] = {};
  if (isObj(input.windows)) {
    for (const id of APP_IDS) {
      const w = input.windows[id];
      if (!isObj(w)) continue;
      windows[id] = {
        rect: sanitizeRect(w.rect),
        open: w.open === true,
        minimized: w.minimized === true,
        maximized: w.maximized === true,
      };
    }
  } else {
    Object.assign(windows, structuredClone(d.windows));
  }

  const pinned = input.pinned === undefined ? [...d.pinned] : uniqApps(input.pinned);
  const zOrder = uniqApps(input.zOrder).filter((id) => windows[id]?.open);
  for (const id of APP_IDS) if (windows[id]?.open && !zOrder.includes(id)) zOrder.push(id);

  const installed = Array.isArray(input.installed)
    ? [...new Set(input.installed.filter((v): v is StoreAppId => isApp(v) && isStoreApp(v)))] : [];

  const offDesk = uniqApps(input.offDesk);
  for (const id of offDesk) delete icons[id];

  return { version: 1, theme, uiScale, wallpaper, wallpaperAt, icons, pinned, windows, zOrder, installed, offDesk };
}

/**
 * Fit the desktop to the apps this server offers. An app that's switched off
 * gives up its desktop cell and bar pin, and its window closes (its size is
 * kept). An available app without a cell (new, or back after being switched
 * off) takes the first empty one, filling columns top to bottom. An app the
 * user took off the desktop (offDesk) gets no cell.
 */
export function reconcileApps(s: OsState, available: readonly AppId[], rowsPerColumn: number): OsState {
  const on = new Set(available);
  const onDesk = (id: AppId) => on.has(id) && !s.offDesk.includes(id);
  const rows = Math.max(1, Math.floor(rowsPerColumn));
  const icons: OsState['icons'] = {};
  for (const id of APP_IDS) if (onDesk(id) && s.icons[id]) icons[id] = s.icons[id];
  const taken = new Set(Object.values(icons).map((p) => `${p!.col},${p!.row}`));
  for (const id of APP_IDS) {
    if (!onDesk(id) || icons[id]) continue;
    for (let i = 0; ; i++) {
      const pos = { col: Math.floor(i / rows), row: i % rows };
      if (taken.has(`${pos.col},${pos.row}`)) continue;
      taken.add(`${pos.col},${pos.row}`);
      icons[id] = pos;
      break;
    }
  }
  const windows: OsState['windows'] = { ...s.windows };
  for (const id of APP_IDS) {
    const w = windows[id];
    if (!on.has(id) && w?.open) windows[id] = { ...w, open: false, minimized: false };
  }
  return {
    ...s,
    icons,
    pinned: s.pinned.filter((id) => on.has(id)),
    windows,
    zOrder: s.zOrder.filter((id) => on.has(id)),
  };
}

/** Check an uploaded wallpaper's real type from its first bytes. */
export function sniffImageType(bytes: Uint8Array): (typeof WALLPAPER_TYPES)[number] | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
