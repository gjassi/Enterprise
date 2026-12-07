/** Sticky notes and Customs endpoints. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { CC_OPENING_DEPOSIT, CUSTOMS_ITEMS, NOTE_MAX_TEXT, type CustomsView, type Note, type OsState, type WalletView } from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { users } from './db/schema.js';
import { entriesTotal } from './wallet/ledger.js';

const email = `apps-${Date.now()}@enterprise.test`;
const other = `apps2-${Date.now()}@enterprise.test`;
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
let cookie2 = '';

async function signup(e: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email: e, password: 'password123' } });
  assert.equal(res.statusCode, 200);
  return String(res.headers['set-cookie']).split(';')[0]!;
}

before(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  cookie = await signup(email);
  cookie2 = await signup(other);
});
after(async () => {
  await db.delete(users).where(eq(users.email, email));
  await db.delete(users).where(eq(users.email, other));
  await app.close();
  await pool.end();
});

const req = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: unknown, c = cookie) =>
  app.inject({ method, url, headers: { cookie: c }, ...(payload === undefined ? {} : { payload: payload as object }) });

test('notes: create, edit, move, recolour, delete; private per user', async () => {
  const created = (await req('POST', '/api/notes', { x: 120.4, y: -5, color: 'pink' })).json().note as Note;
  assert.deepEqual([created.x, created.y, created.color, created.text], [120, 0, 'pink', '']);

  const long = 'x'.repeat(NOTE_MAX_TEXT + 50);
  const edited = (await req('PATCH', `/api/notes/${created.id}`, { text: long, x: 300, color: 'nope' })).json().note as Note;
  assert.equal(edited.text.length, NOTE_MAX_TEXT);
  assert.equal(edited.x, 300);
  assert.equal(edited.color, 'pink', 'invalid colour ignored');

  assert.equal((await req('PATCH', `/api/notes/${created.id}`, { text: 'mine' }, cookie2)).statusCode, 404);
  assert.deepEqual((await req('GET', '/api/notes', undefined, cookie2)).json().notes, []);
  await req('DELETE', `/api/notes/${created.id}`, undefined, cookie2);
  assert.equal((await req('GET', '/api/notes')).json().notes.length, 1, "another user can't delete it");

  await req('DELETE', `/api/notes/${created.id}`);
  assert.deepEqual((await req('GET', '/api/notes')).json().notes, []);
  assert.equal((await app.inject({ method: 'GET', url: '/api/notes' })).statusCode, 401);
});

const amber = CUSTOMS_ITEMS.find((i) => i.id === 'theme.amber')!;

test('customs: buying needs a CosmoBank account', async () => {
  const v = (await req('GET', '/api/customs')).json() as CustomsView;
  assert.deepEqual(v.owned, []);
  const price = v.items.find((i) => i.id === amber.id)!.price;
  const res = await req('POST', '/api/customs/buy', { itemId: amber.id, price });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /CosmoBank account/);
  assert.deepEqual(((await req('GET', '/api/customs')).json() as CustomsView).owned, []);
});

test('customs: a locked theme or wallpaper never sticks in desktop state', async () => {
  const s = (await req('PUT', '/api/os/state', { state: { theme: 'amber', wallpaper: 'aurora' } })).json().state as OsState;
  assert.equal(s.theme, 'default');
  assert.equal(s.wallpaper, 'horizon');
});

test('customs: buy charges once, unlocks, and keeps the ledger balanced', async () => {
  await req('POST', '/api/wallet/open', {});
  const v = (await req('GET', '/api/customs')).json() as CustomsView;
  const price = v.items.find((i) => i.id === amber.id)!.price;

  const stale = await req('POST', '/api/customs/buy', { itemId: amber.id, price: price + 1 });
  assert.equal(stale.statusCode, 409, 'a price the server no longer quotes is refused');

  const bought = (await req('POST', '/api/customs/buy', { itemId: amber.id, price })).json() as CustomsView;
  assert.deepEqual(bought.owned, [amber.id]);
  const again = await req('POST', '/api/customs/buy', { itemId: amber.id, price });
  assert.equal(again.statusCode, 400);

  const w = (await req('GET', '/api/wallet')).json() as WalletView;
  assert.equal(w.account!.balance, CC_OPENING_DEPOSIT - price);
  assert.equal(w.entries[0]!.kind, 'purchase');
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  assert.equal(await db.transaction((tx) => entriesTotal(tx, u!.id)), w.account!.balance);

  const s = (await req('PUT', '/api/os/state', { state: { theme: 'amber', wallpaper: 'aurora' } })).json().state as OsState;
  assert.equal(s.theme, 'amber', 'owned theme sticks');
  assert.equal(s.wallpaper, 'horizon', 'unowned wallpaper still refused');
});

test('customs: not enough CC means nothing is granted', async () => {
  // Spend down: the balance is 60 CC; buying everything else (15 + 15 + 40) can't all fit.
  const v = (await req('GET', '/api/customs')).json() as CustomsView;
  const results: number[] = [];
  for (const id of ['wallpaper.aurora', 'wallpaper.scanlines', 'theme.ice']) {
    const price = v.items.find((i) => i.id === id)!.price;
    results.push((await req('POST', '/api/customs/buy', { itemId: id, price })).statusCode);
  }
  assert.deepEqual(results, [200, 200, 400]);
  const after = (await req('GET', '/api/customs')).json() as CustomsView;
  assert.equal(after.owned.includes('theme.ice'), false);
  assert.equal(((await req('GET', '/api/wallet')).json() as WalletView).account!.balance, CC_OPENING_DEPOSIT - 40 * 100 - 30 * 100);
});
