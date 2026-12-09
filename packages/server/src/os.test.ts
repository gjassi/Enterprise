/** COS-9 OS state and wallpaper endpoints, through the real Fastify app. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { WALLPAPER_MAX_BYTES, type OsState } from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { users } from './db/schema.js';

const email = `os-${Date.now()}@enterprise.test`;
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

before(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password: 'password123' } });
  assert.equal(res.statusCode, 200);
  cookie = String(res.headers['set-cookie']).split(';')[0]!;
});
after(async () => {
  await db.delete(users).where(eq(users.email, email));
  await app.close();
  await pool.end();
});

const get = (url: string, withCookie = true) => app.inject({ method: 'GET', url, headers: withCookie ? { cookie } : {} });

test('OS endpoints require a session', async () => {
  assert.equal((await get('/api/os/state', false)).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url: '/api/os/state', payload: { state: {} } })).statusCode, 401);
  assert.equal((await get('/api/me', false)).statusCode, 401);
});

test('new users get the default desktop', async () => {
  const s = (await get('/api/os/state')).json().state as OsState;
  assert.equal(s.theme, 'default');
  assert.deepEqual(s.pinned, ['enterprise', 'settings']);
  assert.equal(s.windows.enterprise?.open, true);
});

test('state round-trips and is sanitized', async () => {
  const put = await app.inject({
    method: 'PUT', url: '/api/os/state', headers: { cookie },
    payload: { state: {
      theme: 'beige', uiScale: 1.3, wallpaper: 'custom', pinned: ['settings'],
      icons: { enterprise: { col: 3, row: 2 } },
      windows: { settings: { rect: { x: 100, y: 80, w: 500, h: 400 }, open: true, minimized: false, maximized: true } },
      zOrder: ['settings'],
    } },
  });
  assert.equal(put.statusCode, 200);
  const s = (await get('/api/os/state')).json().state as OsState;
  assert.equal(s.theme, 'beige');
  assert.equal(s.uiScale, 1.3);
  assert.equal(s.wallpaper, 'horizon', 'custom without an upload falls back');
  assert.deepEqual(s.pinned, ['settings']);
  assert.deepEqual(s.icons.enterprise, { col: 3, row: 2 });
  assert.deepEqual(s.windows.settings, { rect: { x: 100, y: 80, w: 500, h: 400 }, open: true, minimized: false, maximized: true });
});

test('oversized or malformed state is refused', async () => {
  const big = await app.inject({ method: 'PUT', url: '/api/os/state', headers: { cookie }, payload: { state: { junk: 'x'.repeat(40_000) } } });
  assert.equal(big.statusCode, 413);
  const bad = await app.inject({ method: 'PUT', url: '/api/os/state', headers: { cookie }, payload: { nope: 1 } });
  assert.equal(bad.statusCode, 400);
});

test('wallpaper upload validates type and size, then serves it', async () => {
  const fake = await app.inject({ method: 'PUT', url: '/api/os/wallpaper', headers: { cookie, 'content-type': 'image/png' }, payload: Buffer.from('<svg/>') });
  assert.equal(fake.statusCode, 415, 'bytes must really be an image');
  const svg = await app.inject({ method: 'PUT', url: '/api/os/wallpaper', headers: { cookie, 'content-type': 'image/svg+xml' }, payload: '<svg/>' });
  assert.equal(svg.statusCode, 415, 'svg is not accepted');
  const huge = Buffer.concat([PNG, Buffer.alloc(WALLPAPER_MAX_BYTES)]);
  const tooBig = await app.inject({ method: 'PUT', url: '/api/os/wallpaper', headers: { cookie, 'content-type': 'image/png' }, payload: huge });
  assert.equal(tooBig.statusCode, 413);

  const ok = await app.inject({ method: 'PUT', url: '/api/os/wallpaper', headers: { cookie, 'content-type': 'image/png' }, payload: PNG });
  assert.equal(ok.statusCode, 200, ok.body);
  const s = ok.json().state as OsState;
  assert.equal(s.wallpaper, 'custom');
  assert.ok(s.wallpaperAt);

  const img = await get(`/api/os/wallpaper?v=${s.wallpaperAt}`);
  assert.equal(img.statusCode, 200);
  assert.equal(img.headers['content-type'], 'image/png');
  assert.deepEqual(img.rawPayload, PNG);

  const del = await app.inject({ method: 'DELETE', url: '/api/os/wallpaper', headers: { cookie } });
  assert.equal(del.json().state.wallpaper, 'horizon');
  assert.equal((await get('/api/os/wallpaper')).statusCode, 404);
});

test('/api/me reports the user and no company before founding', async () => {
  const me = (await get('/api/me')).json();
  assert.equal(me.user.email, email);
  assert.equal(me.company, null);
  assert.equal(typeof me.timeScale, 'number');
});

test('the browser app needs BROWSER_APP=on and DEV_TOOLS, else it is hidden and unreachable', async () => {
  const saved = { dev: process.env.DEV_TOOLS, app: process.env.BROWSER_APP };
  const check = async (dev: string | undefined, browser: string | undefined, expected: boolean) => {
    process.env.DEV_TOOLS = dev;
    if (browser === undefined) delete process.env.BROWSER_APP; else process.env.BROWSER_APP = browser;
    const a = await buildApp({ logger: false });
    try {
      const me = (await a.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json();
      assert.equal(me.features.browser, expected, `DEV_TOOLS=${dev} BROWSER_APP=${browser}`);
      const ws = await a.inject({ method: 'GET', url: '/api/browser/ws', headers: { cookie, connection: 'upgrade', upgrade: 'websocket' } });
      if (!expected) assert.equal(ws.statusCode, 404);
    } finally {
      await a.close();
    }
  };
  try {
    await check('false', 'on', false);
    await check('true', undefined, false);
    await check('true', 'off', false);
    await check('true', 'on', true);
  } finally {
    process.env.DEV_TOOLS = saved.dev;
    if (saved.app === undefined) delete process.env.BROWSER_APP; else process.env.BROWSER_APP = saved.app;
  }
});

test('/api/config is public and returns the boot settings and switched-off apps', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/config' });
  assert.equal(res.statusCode, 200);
  const c = res.json();
  assert.equal(typeof c.boot.speed, 'number');
  assert.ok(['enter', 'any', 'auto'].includes(c.boot.exit));
  assert.equal(typeof c.boot.panels.clock, 'boolean');
  assert.ok(Array.isArray(c.appsOff));
  assert.ok(!c.appsOff.includes('enterprise') && !c.appsOff.includes('settings'));
});
