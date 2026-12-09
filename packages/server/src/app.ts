import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { db } from './db/client.js';
import { AuthError, SESSION_COOKIE, login, logout, signup, userFromToken } from './auth.js';
import { executeCommand, prepare } from './commands/index.js';
import { buildState } from './game/snapshot.js';
import { eq } from 'drizzle-orm';
import { getScale } from './game/time.js';
import { devToolsEnabled } from './game/dev.js';
import { users } from './db/schema.js';
import { registerOsRoutes } from './os.js';
import { registerWalletRoutes } from './wallet/routes.js';
import { registerNotesRoutes } from './notes.js';
import { registerCustomsRoutes } from './customs/routes.js';
import { registerNebulaRoutes } from './nebula/routes.js';
import { registerBlackjackRoutes } from './nebula/blackjack.js';
import { registerHaltingRoutes } from './halting/routes.js';
import { browserEnabled } from './browser/host.js';
import { registerBrowserRoutes } from './browser/routes.js';

export async function buildApp(opts: { logger?: boolean } = {}) {
const app = Fastify({ logger: opts.logger === false ? false : { level: 'info' }, disableRequestLogging: true });
await app.register(cookie);

const isProd = process.env.NODE_ENV === 'production';
function setSession(reply: FastifyReply, token: string, expires: Date) {
  reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/', expires });
}

async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<number | null> {
  const userId = await userFromToken(req.cookies[SESSION_COOKIE]);
  if (!userId) {
    reply.code(401).send({ error: 'Not signed in.' });
    return null;
  }
  return userId;
}

type Creds = { email?: string; password?: string };

app.post<{ Body: Creds }>('/api/auth/signup', async (req, reply) => {
  try {
    const s = await signup(String(req.body?.email ?? ''), String(req.body?.password ?? ''));
    setSession(reply, s.token, s.expiresAt);
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthError) return reply.code(400).send({ error: e.message });
    throw e;
  }
});

app.post<{ Body: Creds }>('/api/auth/login', async (req, reply) => {
  try {
    const s = await login(String(req.body?.email ?? ''), String(req.body?.password ?? ''));
    setSession(reply, s.token, s.expiresAt);
    return { ok: true };
  } catch (e) {
    if (e instanceof AuthError) return reply.code(401).send({ error: e.message });
    throw e;
  }
});

app.post('/api/auth/logout', async (req, reply) => {
  await logout(req.cookies[SESSION_COOKIE]);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  return { ok: true };
});

/** Resolves everything due (offline catch-up), then returns the full snapshot. */
app.get('/api/state', async (req, reply) => {
  const userId = await requireUser(req, reply);
  if (!userId) return;
  return db.transaction(async (tx) => {
    const now = new Date();
    const company = await prepare(tx, userId, now);
    return buildState(tx, userId, company, now);
  });
});

/** readOnly: used by pinned pages; refuses any command that would change state. */
app.post<{ Body: { line?: string; readOnly?: boolean } }>('/api/command', async (req, reply) => {
  const userId = await requireUser(req, reply);
  if (!userId) return;
  const line = String(req.body?.line ?? '').slice(0, 600);
  return executeCommand(userId, line, { readOnly: req.body?.readOnly === true });
});

/** Cheap session check for the desktop: who is signed in, and the game clock if a company is running. */
app.get('/api/me', async (req, reply) => {
  const userId = await requireUser(req, reply);
  if (!userId) return;
  return db.transaction(async (tx) => {
    const now = new Date();
    const company = await prepare(tx, userId, now);
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, userId));
    return {
      user: { email: user!.email },
      company: company ? { name: company.name, foundedAt: company.foundedAt.getTime() } : null,
      timeScale: getScale(),
      serverNow: now.getTime(),
      devTools: devToolsEnabled(),
      features: { browser: browserEnabled() },
    };
  });
});

registerOsRoutes(app, requireUser);
registerWalletRoutes(app, requireUser);
registerNotesRoutes(app, requireUser);
registerCustomsRoutes(app, requireUser);
registerNebulaRoutes(app, requireUser);
registerBlackjackRoutes(app, requireUser);
registerHaltingRoutes(app, requireUser);
if (browserEnabled()) await registerBrowserRoutes(app);
return app;
}

