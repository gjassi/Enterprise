import type WebSocket from 'ws';
import { BROWSER_HOME, parseClientMsg, type ClientMsg, type Phase, type ServerMsg } from '@enterprise/shared';
import { Cdp } from './cdp.js';
import { containersStop, containersUp, waitForDevtools } from './docker.js';
import { devToolsEnabled } from '../game/dev.js';

/** After the app's window closes (socket gone), wait this long before powering down. Covers reloads. */
const CLOSE_GRACE_MS = 15_000;
/** Minimized/hidden for this long: power down to free memory. */
const IDLE_MS = 5 * 60_000;
/** On server start, stop leftover containers unless a client shows up. */
const BOOT_REAP_MS = 60_000;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const PAGE_STYLE = `body{margin:0;min-height:100vh;background:#000;color:#33ff66;font:15px/1.55 'IBM Plex Mono',Menlo,monospace;display:flex;align-items:center;justify-content:center}
main{width:min(640px,90vw)}h1{font-size:13px;letter-spacing:.5em;font-weight:400;color:#e8ffe8;margin:0 0 4px}p{margin:.2em 0}.dim{color:#1c8a3c}
input{width:100%;box-sizing:border-box;margin:18px 0 10px;background:#000;color:#e8ffe8;border:1px solid #1c8a3c;padding:10px 12px;font:inherit;outline:none}input:focus{border-color:#33ff66;box-shadow:0 0 12px rgba(51,255,102,.25)}
a{color:#33ff66;margin-right:1.4em}a:hover{color:#e8ffe8}`;

const HOME_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>COSMOS Navigator</title><style>${PAGE_STYLE}</style></head><body><main>
<h1>C O S M O S &nbsp; N A V I G A T O R</h1><p class="dim">COS-9 remote node uplink &middot; local and private networks sealed</p>
<form action="https://duckduckgo.com/" method="get"><input name="q" placeholder="Search the outer net, or type an address above" autofocus autocomplete="off"></form>
<p><a href="https://en.wikipedia.org/wiki/Asteroid_mining">Asteroid mining</a><a href="https://news.ycombinator.com/">Hacker News</a><a href="https://apod.nasa.gov/apod/">NASA APOD</a></p>
</main></body></html>`;

const errorHtml = (url: string, code: string) => `<!doctype html><html><head><meta charset="utf-8"><title>Uplink failed</title><style>${PAGE_STYLE}</style></head><body><main>
<h1>U P L I N K &nbsp; F A I L E D</h1><p>Could not reach <b>${esc(url)}</b></p>
<p class="dim">${code === 'net::ERR_TUNNEL_CONNECTION_FAILED'
    ? 'The egress gate refused the route (local and private addresses are sealed off) or the site could not be found.'
    : esc(code)}</p></main></body></html>`;

const COPY_JS = `(() => { const a = document.activeElement;
  if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /^(text|search|url|email|tel|number)$/i.test(a.type))) && a.selectionStart != null)
    return a.value.slice(a.selectionStart, a.selectionEnd);
  return String(getSelection() ?? ''); })()`;

/**
 * The one remote browser (single operator, dev tool). Owns the containers, the
 * DevTools connection and the page, and bridges one client socket to them.
 */
export class BrowserHost {
  private client: WebSocket | null = null;
  private owner: number | null = null;
  private phase: Phase = 'stopped';
  private message = '';
  private starting: Promise<void> | null = null;
  private cdp: Cdp | null = null;
  private sid = '';
  private targetId = '';
  private mainFrame = '';
  private view = { w: 1024, h: 640 };
  private paused = false;
  private casting = false;
  private pendingAck: number | null = null;
  private url = BROWSER_HOME;
  private title = '';
  private loading = false;
  private history = { canBack: false, canForward: false };
  private lastNavError: { url: string; code: string } | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private closeTimer: NodeJS.Timeout | null = null;
  private pageTimer: NodeJS.Timeout | null = null;
  private ackTimer: NodeJS.Timeout | null = null;
  private crashes: number[] = [];
  /** Container start/stop steps run one at a time, so a quick reopen never races a power-down. */
  private lifecycle: Promise<unknown> = Promise.resolve();
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lifecycle.then(fn, fn);
    this.lifecycle = run.catch(() => {});
    return run;
  }

  constructor() {
    this.closeTimer = setTimeout(() => { if (!this.client) this.powerDown(); }, BOOT_REAP_MS);
  }

  /* ---------- client socket ---------- */

  attach(ws: WebSocket, userId: number) {
    if (this.owner !== null && this.owner !== userId && this.phase !== 'stopped') {
      ws.close(4403, 'The remote node is in use by another operator.');
      return;
    }
    this.owner = userId;
    if (this.client && this.client !== ws) this.client.close(4000, 'Opened in another window.');
    this.client = ws;
    this.clearTimer('closeTimer');
    this.clearTimer('idleTimer');
    this.paused = false;

    ws.on('message', (data, isBinary) => {
      if (isBinary || ws !== this.client) return;
      const m = parseClientMsg(String(data));
      if (m) this.handle(m).catch(() => {});
    });
    ws.on('close', () => {
      if (ws !== this.client) return;
      this.client = null;
      this.stopCast();
      this.closeTimer = setTimeout(() => this.powerDown(), CLOSE_GRACE_MS);
    });

    this.send({ t: 'status', phase: this.phase === 'stopped' ? 'starting' : this.phase, message: this.message });
    if (this.phase === 'ready') {
      this.send({ t: 'viewport', ...this.view });
      this.pushPage(0);
      this.startCast();
    } else {
      this.ensureStarted();
    }
  }

  private send(m: ServerMsg) {
    if (this.client?.readyState === 1) this.client.send(JSON.stringify(m));
  }

  private setPhase(phase: Phase, message = '') {
    this.phase = phase;
    this.message = message;
    this.send({ t: 'status', phase, message });
  }

  private clearTimer(k: 'idleTimer' | 'closeTimer' | 'pageTimer' | 'ackTimer') {
    if (this[k]) clearTimeout(this[k]!);
    this[k] = null;
  }

  private async handle(m: ClientMsg) {
    if (m.t === 'ping') return this.send({ t: 'pong', at: m.at });
    if (m.t === 'pause') {
      this.paused = true;
      this.stopCast();
      this.clearTimer('idleTimer');
      this.idleTimer = setTimeout(() => this.powerDown(), IDLE_MS);
      return;
    }
    if (m.t === 'resume') {
      this.paused = false;
      this.clearTimer('idleTimer');
      if (this.phase === 'ready') this.startCast(); else this.ensureStarted();
      return;
    }
    if (m.t === 'resize') {
      if (m.w === this.view.w && m.h === this.view.h) return;
      this.view = { w: m.w, h: m.h };
      if (this.phase !== 'ready') return;
      await this.s('Emulation.setDeviceMetricsOverride', { width: m.w, height: m.h, deviceScaleFactor: 1, mobile: false });
      this.send({ t: 'viewport', ...this.view });
      if (this.casting) { this.stopCast(); this.startCast(); }
      return;
    }
    if (m.t === 'ack') {
      await this.ackFrame();
      return;
    }
    if (this.phase !== 'ready') return;
    switch (m.t) {
      case 'nav': return this.navigate(m.url);
      case 'back': case 'forward': {
        const h = await this.s<{ currentIndex: number; entries: { id: number }[] }>('Page.getNavigationHistory');
        const e = h.entries[h.currentIndex + (m.t === 'back' ? -1 : 1)];
        if (e) await this.s('Page.navigateToHistoryEntry', { entryId: e.id });
        return;
      }
      case 'reload': return this.url === BROWSER_HOME ? this.navigate(BROWSER_HOME) : this.s('Page.reload', {});
      case 'stop': return this.s('Page.stopLoading');
      case 'mouse':
        return this.s('Input.dispatchMouseEvent', { type: m.type, x: m.x, y: m.y, button: m.button, buttons: m.buttons, clickCount: m.clickCount, modifiers: m.modifiers });
      case 'wheel':
        return this.s('Input.dispatchMouseEvent', { type: 'mouseWheel', x: m.x, y: m.y, deltaX: m.dx, deltaY: m.dy, modifiers: m.modifiers });
      case 'key':
        return this.s('Input.dispatchKeyEvent', {
          type: m.type, key: m.key, code: m.code, text: m.text || undefined, unmodifiedText: m.text || undefined,
          windowsVirtualKeyCode: m.keyCode, nativeVirtualKeyCode: m.keyCode, modifiers: m.modifiers, location: m.location,
        });
      case 'insert': return this.s('Input.insertText', { text: m.text });
      case 'copy': {
        const r = await this.s<{ result: { value?: unknown } }>('Runtime.evaluate', { expression: COPY_JS, returnByValue: true });
        return this.send({ t: 'copied', text: typeof r.result.value === 'string' ? r.result.value : '' });
      }
      case 'dialog': return this.s('Page.handleJavaScriptDialog', { accept: m.accept, promptText: m.text });
    }
  }

  /* ---------- lifecycle ---------- */

  private ensureStarted() {
    if (this.phase === 'ready' || this.starting) return;
    this.starting = this.start()
      .catch((e: Error) => { this.dropCdp(); this.setPhase('error', e.message); })
      .finally(() => { this.starting = null; });
  }

  private async start() {
    this.setPhase('starting', 'Establishing uplink...');
    await this.serial(containersUp);
    const wsUrl = await waitForDevtools();
    const cdp = await Cdp.connect(wsUrl);
    this.cdp = cdp;
    cdp.onClose(() => this.onCdpClosed(cdp));
    cdp.on((method, params, sessionId) => this.onEvent(method, params, sessionId));

    await cdp.send('Target.setDiscoverTargets', { discover: true });
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
    const { userAgent } = await cdp.send<{ userAgent: string }>('Browser.getVersion');
    const { targetInfos } = await cdp.send<{ targetInfos: { targetId: string; type: string }[] }>('Target.getTargets');
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    for (const t of targetInfos) if (t.type === 'page') cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    this.targetId = targetId;
    this.sid = sessionId;

    await this.s('Page.enable');
    await this.s('Emulation.setUserAgentOverride', { userAgent: userAgent.replace('HeadlessChrome', 'Chrome'), acceptLanguage: 'en-US,en' });
    await this.s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.s('Emulation.setDeviceMetricsOverride', { width: this.view.w, height: this.view.h, deviceScaleFactor: 1, mobile: false });
    const tree = await this.s<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree');
    this.mainFrame = tree.frameTree.frame.id;

    this.phase = 'ready';
    this.setPhase('ready');
    this.send({ t: 'viewport', ...this.view });
    await this.navigate(this.url);
    if (this.client && !this.paused) this.startCast();
  }

  /** Stop the containers and forget the page (the URL is kept so the next start reopens it). */
  async powerDown() {
    this.clearTimer('idleTimer');
    this.clearTimer('closeTimer');
    const wasUp = this.phase !== 'stopped' || this.cdp;
    this.dropCdp();
    this.phase = 'stopped';
    this.message = 'Remote node powered down to save memory.';
    this.send({ t: 'status', phase: 'stopped', message: this.message });
    if (!this.client) this.owner = null;
    if (wasUp || !this.client) await this.serial(containersStop);
  }

  private dropCdp() {
    const c = this.cdp;
    this.cdp = null;
    this.casting = false;
    this.pendingAck = null;
    c?.close();
  }

  private onCdpClosed(cdp: Cdp) {
    if (cdp !== this.cdp) return; // we closed it on purpose
    this.cdp = null;
    this.casting = false;
    this.pendingAck = null;
    const now = Date.now();
    this.crashes = [...this.crashes.filter((t) => now - t < 60_000), now];
    if (this.crashes.length > 3) {
      this.setPhase('error', 'The remote browser keeps exiting (it may be hitting its memory cap). Reload to try again.');
      return;
    }
    this.setPhase('starting', 'Remote browser exited (it may have hit its memory cap). Restarting...');
    this.phase = 'stopped';
    if (this.client && !this.paused) this.ensureStarted();
  }

  /* ---------- page ---------- */

  private s<T = any>(method: string, params: object = {}): Promise<T> {
    if (!this.cdp) return Promise.reject(new Error('not connected'));
    return this.cdp.send<T>(method, params, this.sid);
  }

  private async navigate(url: string) {
    this.lastNavError = null;
    if (url === BROWSER_HOME) {
      this.url = BROWSER_HOME;
      await this.s('Page.navigate', { url: 'about:blank' });
      return;
    }
    const r = await this.s<{ errorText?: string }>('Page.navigate', { url });
    if (r.errorText && r.errorText !== 'net::ERR_ABORTED') {
      this.lastNavError = { url, code: r.errorText };
      setTimeout(() => this.showError(), 50);
    }
  }

  private async showError() {
    const e = this.lastNavError;
    if (!e) return;
    await this.s('Page.setDocumentContent', { frameId: this.mainFrame, html: errorHtml(e.url, e.code) }).catch(() => {});
  }

  private async ackFrame() {
    this.clearTimer('ackTimer');
    if (this.pendingAck === null || this.phase !== 'ready') return;
    const id = this.pendingAck;
    this.pendingAck = null;
    await this.s('Page.screencastFrameAck', { sessionId: id });
  }

  private startCast() {
    if (this.casting || this.phase !== 'ready' || !this.client || this.paused) return;
    this.casting = true;
    this.pendingAck = null;
    this.s('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: this.view.w, maxHeight: this.view.h, everyNthFrame: 1 }).catch(() => {});
  }

  private stopCast() {
    if (!this.casting) return;
    this.casting = false;
    this.pendingAck = null;
    this.s('Page.stopScreencast').catch(() => {});
  }

  /** Coalesced page-state push (history buttons, URL, title, loading). */
  private pushPage(delay = 40) {
    this.clearTimer('pageTimer');
    this.pageTimer = setTimeout(async () => {
      this.pageTimer = null;
      try {
        const h = await this.s<{ currentIndex: number; entries: { url: string; title: string }[] }>('Page.getNavigationHistory');
        const cur = h.entries[h.currentIndex];
        this.history = { canBack: h.currentIndex > 0, canForward: h.currentIndex < h.entries.length - 1 };
        if (cur) {
          const isHome = cur.url === 'about:blank' || cur.url === '';
          this.url = isHome ? BROWSER_HOME : this.lastNavError?.url ?? cur.url;
          if (cur.title && !isHome) this.title = cur.title;
          if (isHome) this.title = 'COSMOS Navigator';
        }
      } catch { /* page gone */ }
      this.send({ t: 'page', url: this.url, title: this.title, ...this.history, loading: this.loading });
    }, delay);
  }

  private onEvent(method: string, p: any, sessionId?: string) {
    if (sessionId && sessionId !== this.sid) return;
    switch (method) {
      case 'Page.screencastFrame': {
        if (!this.client || !this.casting || this.paused) {
          this.cdp?.send('Page.screencastFrameAck', { sessionId: p.sessionId }, this.sid).catch(() => {});
          return;
        }
        // One frame in flight: the next is produced only after the client draws this one.
        // If the client never answers (stuck tab), ack anyway after a while so the stream can't freeze.
        this.pendingAck = p.sessionId;
        this.client.send(Buffer.from(p.data, 'base64'), { binary: true });
        this.clearTimer('ackTimer');
        this.ackTimer = setTimeout(() => { this.ackFrame().catch(() => {}); }, 2000);
        return;
      }
      case 'Page.frameStartedLoading':
        if (p.frameId === this.mainFrame) { this.loading = true; this.pushPage(); }
        return;
      case 'Page.frameStoppedLoading':
        if (p.frameId === this.mainFrame) { this.loading = false; this.pushPage(); }
        return;
      case 'Page.frameNavigated':
        if (p.frame.parentId) return;
        this.mainFrame = p.frame.id;
        if (p.frame.url === 'about:blank') {
          this.lastNavError = null;
          this.s('Page.setDocumentContent', { frameId: p.frame.id, html: HOME_HTML }).catch(() => {});
        } else if (!p.frame.url.startsWith('chrome-error:')) {
          this.lastNavError = null;
        }
        this.pushPage();
        return;
      case 'Page.navigatedWithinDocument':
        if (p.frameId === this.mainFrame) this.pushPage();
        return;
      case 'Page.javascriptDialogOpening':
        if (p.type === 'beforeunload' || !this.client) {
          this.s('Page.handleJavaScriptDialog', { accept: p.type === 'beforeunload' }).catch(() => {});
          return;
        }
        this.send({ t: 'dialog', kind: p.type, message: String(p.message ?? '').slice(0, 2000), defaultPrompt: String(p.defaultPrompt ?? '') });
        return;
      case 'Page.javascriptDialogClosed':
        this.send({ t: 'dialogClosed' });
        return;
      case 'Inspector.targetCrashed':
        this.setPhase('starting', 'The page crashed. Reopening...');
        this.phase = 'stopped';
        this.dropCdp();
        if (this.client && !this.paused) this.ensureStarted();
        return;
      case 'Target.targetInfoChanged':
      case 'Target.targetCreated': {
        const t = p.targetInfo;
        if (t.targetId === this.targetId) {
          if (t.title && t.url !== 'about:blank') { this.title = t.title; this.pushPage(); }
          return;
        }
        // Pop-ups and target=_blank links: open them in this tab instead.
        if (t.type === 'page' && t.openerId === this.targetId && t.url && t.url !== 'about:blank') {
          this.cdp?.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
          this.navigate(t.url).catch(() => {});
        }
        return;
      }
    }
  }
}

let host: BrowserHost | null = null;
export const browserHost = () => (host ??= new BrowserHost());
export const existingBrowserHost = () => host;
/** Opt-in and dev-only: needs BROWSER_APP=on and DEV_TOOLS=true (never in production). */
export const browserEnabled = () => devToolsEnabled() && process.env.BROWSER_APP === 'on';
