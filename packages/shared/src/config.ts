/**
 * COS-9 settings that live in .env: which apps exist and how the boot plays.
 * They apply to everyone on this server. The server reads them from the
 * environment (and re-reads .env in development, so an edit applies on the
 * next page load or Reboot) and sends them to the client at GET /api/config.
 * Every setting has a default equal to how COS-9 behaves without it.
 */
import { APP_IDS, type AppId } from './os.js';

/** Boot instruments that can be switched off. (Peripherals is shelved in code: it has no place in the layout.) */
export const BOOT_PANELS = ['kernel', 'memory', 'signature', 'clock', 'compositor', 'relay', 'session'] as const;
export type BootPanel = (typeof BOOT_PANELS)[number];

/** How the finished boot is left: Enter only, any key or click, or on its own after BOOT_AUTO_EXIT_MS. */
export const BOOT_EXITS = ['enter', 'any', 'auto'] as const;
export type BootExit = (typeof BOOT_EXITS)[number];

export interface BootConfig {
  /** Signing in or registering plays the boot. Off: straight to the desktop. */
  onSignIn: boolean;
  /** A page load plays the boot too (normally it goes straight to the desktop or sign-in). */
  onReload: boolean;
  /** Timeline speed: 2 plays twice as fast, 0.5 half as fast. The CRT effects keep their own pace. */
  speed: number;
  crtOn: boolean;
  crtOff: boolean;
  /** Ask for browser full screen when the boot starts and when it's left. */
  fullscreen: boolean;
  /** Esc skips to the end at any point (still waits for the session check). */
  skippable: boolean;
  exit: BootExit;
  /** For exit "auto": ms after the prompt prints. */
  autoExitMs: number;
  /** Instrument panels; an off panel's check runs as a quick plain line. */
  panels: Record<BootPanel, boolean>;
  /** The 40-channel strip along the bottom. */
  telemetry: boolean;
}

export interface OsConfig {
  boot: BootConfig;
  /** Apps switched off: hidden everywhere (desktop, bar, search, CosmoStore). Their data is kept. */
  appsOff: AppId[];
}

export const DEFAULT_BOOT_CONFIG: BootConfig = {
  onSignIn: true,
  onReload: false,
  speed: 1,
  crtOn: true,
  crtOff: true,
  fullscreen: true,
  skippable: false,
  exit: 'enter',
  autoExitMs: 1500,
  panels: Object.fromEntries(BOOT_PANELS.map((p) => [p, true])) as Record<BootPanel, boolean>,
  telemetry: true,
};

/** Apps that can't be switched off: without them there's no way in or out. */
export const ALWAYS_ON_APPS: readonly AppId[] = ['enterprise', 'settings'];

export const DEFAULT_OS_CONFIG: OsConfig = { boot: DEFAULT_BOOT_CONFIG, appsOff: [] };

/** APP_<ID> names the env var for an app, e.g. APP_NEBULA, APP_CALCULATOR. */
export const appEnvKey = (id: AppId) => `APP_${id.toUpperCase()}`;

type Env = Record<string, string | undefined>;

/** on/true/1/yes and off/false/0/no; anything else (or unset) keeps the default. */
function flag(v: string | undefined, fallback: boolean): boolean {
  const s = v?.trim().toLowerCase();
  if (s === 'on' || s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'off' || s === 'false' || s === '0' || s === 'no') return false;
  return fallback;
}
function number(v: string | undefined, min: number, max: number, fallback: number): number {
  const n = Number(v?.trim());
  return v?.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Read the settings from an environment. Bad values fall back to the default rather than failing. */
export function parseOsConfig(env: Env): OsConfig {
  const d = DEFAULT_BOOT_CONFIG;
  const exit = env.BOOT_EXIT?.trim().toLowerCase();
  const boot: BootConfig = {
    onSignIn: flag(env.BOOT_ON_SIGN_IN, d.onSignIn),
    onReload: flag(env.BOOT_ON_RELOAD, d.onReload),
    speed: number(env.BOOT_SPEED, 0.1, 20, d.speed),
    crtOn: flag(env.BOOT_CRT_ON, d.crtOn),
    crtOff: flag(env.BOOT_CRT_OFF, d.crtOff),
    fullscreen: flag(env.BOOT_FULLSCREEN, d.fullscreen),
    skippable: flag(env.BOOT_SKIPPABLE, d.skippable),
    exit: (BOOT_EXITS as readonly string[]).includes(exit ?? '') ? (exit as BootExit) : d.exit,
    autoExitMs: Math.round(number(env.BOOT_AUTO_EXIT_MS, 0, 60_000, d.autoExitMs)),
    panels: Object.fromEntries(BOOT_PANELS.map((p) => [p, flag(env[`BOOT_PANEL_${p.toUpperCase()}`], d.panels[p])])) as Record<BootPanel, boolean>,
    telemetry: flag(env.BOOT_TELEMETRY, d.telemetry),
  };
  const appsOff = APP_IDS.filter((id) => !ALWAYS_ON_APPS.includes(id) && !flag(env[appEnvKey(id)], true));
  return { boot, appsOff };
}
