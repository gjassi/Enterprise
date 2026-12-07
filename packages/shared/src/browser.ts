/**
 * COSMOS Navigator wire protocol (client <-> game server over one WebSocket).
 * Frames travel as binary JPEG messages; everything else is JSON below.
 * The server only ever forwards the validated shapes here to Chromium.
 */

export const BROWSER_HOME = 'cosmos:home';
export const SEARCH_URL = 'https://duckduckgo.com/?q=';

/** CDP modifier bits. */
export const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 } as const;

export type MouseButton = 'none' | 'left' | 'middle' | 'right';

export type ClientMsg =
  | { t: 'resize'; w: number; h: number }
  | { t: 'nav'; url: string }
  | { t: 'back' } | { t: 'forward' } | { t: 'reload' } | { t: 'stop' }
  | { t: 'mouse'; type: 'mousePressed' | 'mouseReleased' | 'mouseMoved'; x: number; y: number; button: MouseButton; buttons: number; clickCount: number; modifiers: number }
  | { t: 'wheel'; x: number; y: number; dx: number; dy: number; modifiers: number }
  | { t: 'key'; type: 'keyDown' | 'rawKeyDown' | 'keyUp'; key: string; code: string; text: string; keyCode: number; modifiers: number; location: number }
  | { t: 'insert'; text: string }
  | { t: 'copy' }
  | { t: 'pause' } | { t: 'resume' }
  | { t: 'ack' }
  | { t: 'ping'; at: number }
  | { t: 'dialog'; accept: boolean; text: string };

export type Phase = 'starting' | 'ready' | 'stopped' | 'error';

export type ServerMsg =
  | { t: 'status'; phase: Phase; message: string }
  | { t: 'page'; url: string; title: string; canBack: boolean; canForward: boolean; loading: boolean }
  | { t: 'dialog'; kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string; defaultPrompt: string }
  | { t: 'dialogClosed' }
  | { t: 'copied'; text: string }
  | { t: 'pong'; at: number }
  | { t: 'viewport'; w: number; h: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null;
const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);

export const MIN_VIEW = { w: 200, h: 120 };
export const MAX_VIEW = { w: 3840, h: 2400 };
const BUTTONS: MouseButton[] = ['none', 'left', 'middle', 'right'];

/** Parse and validate one client message. Anything malformed returns null and is dropped. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!isObj(m) || typeof m.t !== 'string') return null;
  switch (m.t) {
    case 'resize': {
      const w = int(m.w, MIN_VIEW.w, MAX_VIEW.w), h = int(m.h, MIN_VIEW.h, MAX_VIEW.h);
      return w && h ? { t: 'resize', w, h } : null;
    }
    case 'nav': {
      const url = str(m.url, 4096);
      return url !== null && url.trim() ? { t: 'nav', url: url.trim() } : null;
    }
    case 'back': case 'forward': case 'reload': case 'stop': case 'copy': case 'pause': case 'resume': case 'ack':
      return { t: m.t };
    case 'ping': {
      const at = num(m.at, 0, Number.MAX_SAFE_INTEGER);
      return at === null ? null : { t: 'ping', at };
    }
    case 'mouse': {
      const type = m.type === 'mousePressed' || m.type === 'mouseReleased' || m.type === 'mouseMoved' ? m.type : null;
      const x = num(m.x, -10000, 10000), y = num(m.y, -10000, 10000);
      const button = BUTTONS.includes(m.button as MouseButton) ? (m.button as MouseButton) : null;
      const buttons = int(m.buttons, 0, 31), clickCount = int(m.clickCount, 0, 3), modifiers = int(m.modifiers, 0, 15);
      if (!type || x === null || y === null || !button || buttons === null || clickCount === null || modifiers === null) return null;
      return { t: 'mouse', type, x, y, button, buttons, clickCount, modifiers };
    }
    case 'wheel': {
      const x = num(m.x, -10000, 10000), y = num(m.y, -10000, 10000);
      const dx = num(m.dx, -20000, 20000), dy = num(m.dy, -20000, 20000), modifiers = int(m.modifiers, 0, 15);
      if (x === null || y === null || dx === null || dy === null || modifiers === null) return null;
      return { t: 'wheel', x, y, dx, dy, modifiers };
    }
    case 'key': {
      const type = m.type === 'keyDown' || m.type === 'rawKeyDown' || m.type === 'keyUp' ? m.type : null;
      const key = str(m.key, 32), code = str(m.code, 32), text = str(m.text, 4);
      const keyCode = int(m.keyCode, 0, 255), modifiers = int(m.modifiers, 0, 15), location = int(m.location, 0, 3);
      if (!type || key === null || code === null || text === null || keyCode === null || modifiers === null || location === null) return null;
      return { t: 'key', type, key, code, text, keyCode, modifiers, location };
    }
    case 'insert': {
      const text = str(m.text, 100_000);
      return text ? { t: 'insert', text } : null;
    }
    case 'dialog': {
      const text = str(m.text ?? '', 10_000);
      return typeof m.accept === 'boolean' && text !== null ? { t: 'dialog', accept: m.accept, text } : null;
    }
    default:
      return null;
  }
}

/**
 * Turn address-bar input into a URL: full URLs pass through (http/https/about
 * and the home page only), bare hosts get https://, anything else is a search.
 */
export function toUrl(input: string): string {
  const s = input.trim();
  if (!s) return BROWSER_HOME;
  if (s === BROWSER_HOME || s === 'home') return BROWSER_HOME;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^about:blank$/i.test(s)) return BROWSER_HOME;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^\s/:]+:\d+(\/|$)/.test(s)) return SEARCH_URL + encodeURIComponent(s);
  if (!/\s/.test(s) && /^(localhost|[^\s/]+\.[a-z]{2,}|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?(\/.*)?$/i.test(s)) return 'https://' + s;
  return SEARCH_URL + encodeURIComponent(s);
}
