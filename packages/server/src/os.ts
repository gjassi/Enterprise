import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { OS_STATE_MAX_BYTES, WALLPAPER_MAX_BYTES, WALLPAPER_TYPES, enforceOwnership, sanitizeOsState, sniffImageType, type OsState } from '@enterprise/shared';
import { ownedIds } from './customs/routes.js';
import { db } from './db/client.js';
import { osState, osWallpapers } from './db/schema.js';

type RequireUser = (req: FastifyRequest, reply: FastifyReply) => Promise<number | null>;

/** Load a user's desktop state, reconciled with what is actually stored. */
export async function loadOsState(userId: number): Promise<OsState> {
  const [row] = await db.select().from(osState).where(eq(osState.userId, userId));
  const [wp] = await db.select({ updatedAt: osWallpapers.updatedAt }).from(osWallpapers).where(eq(osWallpapers.userId, userId));
  return enforceOwnership(reconcile(sanitizeOsState(row?.state), wp?.updatedAt ?? null), await ownedIds(db, userId));
}

/** The server owns wallpaperAt; "custom" falls back to a built-in if nothing was uploaded. */
function reconcile(s: OsState, uploadedAt: Date | null): OsState {
  s.wallpaperAt = uploadedAt ? uploadedAt.getTime() : null;
  if (s.wallpaper === 'custom' && !uploadedAt) s.wallpaper = 'horizon';
  return s;
}

export function registerOsRoutes(app: FastifyInstance, requireUser: RequireUser) {
  // Raw image bodies for wallpaper uploads only; anything else is 415.
  app.addContentTypeParser([...WALLPAPER_TYPES], { parseAs: 'buffer', bodyLimit: WALLPAPER_MAX_BYTES }, (_req, body, done) => done(null, body));

  app.get('/api/os/state', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    return { state: await loadOsState(userId) };
  });

  app.put<{ Body: { state?: unknown } }>('/api/os/state', { bodyLimit: OS_STATE_MAX_BYTES }, async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    if (!req.body || typeof req.body !== 'object' || !('state' in req.body)) return reply.code(400).send({ error: 'Expected { state }.' });
    const [wp] = await db.select({ updatedAt: osWallpapers.updatedAt }).from(osWallpapers).where(eq(osWallpapers.userId, userId));
    // Paid themes and wallpapers only stick once bought in Customs.
    const state = enforceOwnership(reconcile(sanitizeOsState(req.body.state), wp?.updatedAt ?? null), await ownedIds(db, userId));
    await db.insert(osState).values({ userId, state, updatedAt: new Date() })
      .onConflictDoUpdate({ target: osState.userId, set: { state, updatedAt: new Date() } });
    return { state };
  });

  app.put('/api/os/wallpaper', { bodyLimit: WALLPAPER_MAX_BYTES }, async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'Send the image bytes as the request body.' });
    const sniffed = sniffImageType(body);
    const declared = String(req.headers['content-type'] ?? '').split(';')[0]!.trim();
    if (!sniffed || sniffed !== declared) return reply.code(415).send({ error: 'Wallpapers must be PNG, JPEG, WebP or GIF images.' });
    const updatedAt = new Date();
    await db.insert(osWallpapers).values({ userId, mime: sniffed, data: body, updatedAt })
      .onConflictDoUpdate({ target: osWallpapers.userId, set: { mime: sniffed, data: body, updatedAt } });
    // Switch to it straight away.
    const state = await loadOsState(userId);
    state.wallpaper = 'custom';
    await db.insert(osState).values({ userId, state, updatedAt })
      .onConflictDoUpdate({ target: osState.userId, set: { state, updatedAt } });
    return { state };
  });

  app.get('/api/os/wallpaper', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    const [wp] = await db.select().from(osWallpapers).where(eq(osWallpapers.userId, userId));
    if (!wp) return reply.code(404).send({ error: 'No wallpaper uploaded.' });
    // Private to the user; the URL carries ?v=<updatedAt> so it can be cached hard.
    return reply.header('content-type', wp.mime).header('cache-control', 'private, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff').send(wp.data);
  });

  app.delete('/api/os/wallpaper', async (req, reply) => {
    const userId = await requireUser(req, reply);
    if (!userId) return;
    await db.delete(osWallpapers).where(eq(osWallpapers.userId, userId));
    return { state: await loadOsState(userId) };
  });
}
