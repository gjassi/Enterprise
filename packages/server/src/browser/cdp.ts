import WebSocket from 'ws';

type Handler = (method: string, params: any, sessionId?: string) => void;

/** Minimal Chrome DevTools Protocol client (flattened sessions). */
export class Cdp {
  private id = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private handlers = new Set<Handler>();
  private closeHandlers = new Set<() => void>();
  closed = false;

  private constructor(private ws: WebSocket) {
    ws.on('message', (data) => {
      let msg: any;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message}`)); else p.resolve(msg.result);
      } else if (msg.method) {
        for (const h of this.handlers) h(msg.method, msg.params, msg.sessionId);
      }
    });
    ws.on('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error('DevTools connection closed'));
      this.pending.clear();
      for (const h of this.closeHandlers) h();
    });
    ws.on('error', () => {});
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
      ws.once('open', () => resolve(new Cdp(ws)));
      ws.once('error', reject);
    });
  }

  send<T = any>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    if (this.closed) return Promise.reject(new Error('DevTools connection closed'));
    const id = ++this.id;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  on(h: Handler) { this.handlers.add(h); }
  onClose(h: () => void) { this.closeHandlers.add(h); }
  close() { if (!this.closed) this.ws.close(); }
}
