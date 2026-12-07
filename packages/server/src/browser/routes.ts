import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { SESSION_COOKIE, userFromToken } from '../auth.js';
import { browserHost, existingBrowserHost } from './host.js';

/** GET /api/browser/ws: the COSMOS Navigator stream (frames out, input in). */
export async function registerBrowserRoutes(app: FastifyInstance) {
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  app.get('/api/browser/ws', { websocket: true }, async (socket, req) => {
    // Refuse cross-site pages: the socket must come from this app's own origin.
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch { /* bad origin */ }
      if (!ok) return socket.close(4403, 'Bad origin.');
    }
    const userId = await userFromToken(req.cookies[SESSION_COOKIE]);
    if (!userId) return socket.close(4401, 'Sign in first.');
    browserHost().attach(socket, userId);
  });

  app.addHook('onClose', async () => {
    await existingBrowserHost()?.powerDown();
  });
}
