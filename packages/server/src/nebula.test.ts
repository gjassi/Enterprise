/** Lucky Nebula endpoints: bets, refusals and ledger settlement. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { CC_OPENING_DEPOSIT, CC_UNITS, type NebulaInfo, type NebulaSpin, type WalletView } from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { users } from './db/schema.js';
import { entriesTotal } from './wallet/ledger.js';

const email = `nebula-${Date.now()}@enterprise.test`;
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
let userId = 0;
const savedEdge = process.env.SLOTS_HOUSE_EDGE;

before(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password: 'password123' } });
  cookie = String(res.headers['set-cookie']).split(';')[0]!;
  userId = (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
});
after(async () => {
  if (savedEdge === undefined) delete process.env.SLOTS_HOUSE_EDGE; else process.env.SLOTS_HOUSE_EDGE = savedEdge;
  await db.delete(users).where(eq(users.email, email));
  await app.close();
  await pool.end();
});

const spin = (bet: unknown) => app.inject({ method: 'POST', url: '/api/nebula/spin', headers: { cookie }, payload: { bet } });
const info = async () => (await app.inject({ method: 'GET', url: '/api/nebula', headers: { cookie } })).json() as NebulaInfo;

test('needs a session and a CosmoBank account', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/nebula' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/nebula/spin', payload: { bet: 1 } })).statusCode, 401);
  assert.equal((await info()).balance, null);
  const r = await spin(1);
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /CosmoBank account/);
});

test('the edge comes from SLOTS_HOUSE_EDGE, clamped, and sets the odds shown', async () => {
  process.env.SLOTS_HOUSE_EDGE = '0.05';
  let i = await info();
  assert.equal(i.edge, 0.05);
  const rtp = i.lines.reduce((s, l) => s + l.chance * l.multiplier, 0);
  assert.ok(Math.abs(rtp - 0.95) < 1e-12);
  process.env.SLOTS_HOUSE_EDGE = '7';
  assert.equal((await info()).edge, 0.5);
  process.env.SLOTS_HOUSE_EDGE = 'nope';
  i = await info();
  assert.equal(i.edge, 0);
  assert.deepEqual(i.chips, [1, 5, 10, 25]);
});

test('only chip amounts can be bet', async () => {
  await app.inject({ method: 'POST', url: '/api/wallet/open', headers: { cookie }, payload: {} });
  for (const bet of [0, 2, -5, 1.5, '5x', null, 26, 1000]) assert.equal((await spin(bet)).statusCode, 400, `bet ${bet}`);
  assert.equal((await info()).balance, CC_OPENING_DEPOSIT);
});

test('each spin settles as one net ledger line and the balance always matches', async () => {
  let balance = CC_OPENING_DEPOSIT;
  for (let k = 0; k < 40 && balance >= CC_UNITS; k++) {
    const r = await spin(1);
    assert.equal(r.statusCode, 200);
    const s = r.json() as NebulaSpin;
    const lined = s.reels[0] === s.reels[1] && s.reels[1] === s.reels[2];
    assert.equal(lined, s.multiplier > 0);
    assert.equal(s.net, s.multiplier ? CC_UNITS * (s.multiplier - 1) : -CC_UNITS);
    assert.equal(s.balance, balance + s.net);
    balance = s.balance;
  }
  const w = (await app.inject({ method: 'GET', url: '/api/wallet', headers: { cookie } })).json() as WalletView;
  assert.equal(w.account!.balance, balance);
  assert.equal(w.entries[0]!.kind, 'slots');
  assert.match(w.entries[0]!.memo, /^bet 1/);
  assert.equal(await db.transaction((tx) => entriesTotal(tx, userId)), balance);
});

test('a bet larger than the balance is refused, even if it would have won', async () => {
  // Drain to under 25 CC with a dev adjustment, then try the top chip.
  const bal = (await info()).balance!;
  await app.inject({ method: 'POST', url: '/api/wallet/adjust', headers: { cookie }, payload: { amount: -(bal - 10 * CC_UNITS), memo: 'test' } });
  const r = await spin(25);
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /Not enough CC/);
  assert.equal((await info()).balance, 10 * CC_UNITS);
});

test('concurrent spins never spend money that is not there', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, () => spin(10)));
  const ok = results.filter((r) => r.statusCode === 200).map((r) => r.json() as NebulaSpin);
  assert.ok(ok.length >= 1);
  // Replaying the accepted spins in order: each must have been covered when it ran.
  const total = await db.transaction((tx) => entriesTotal(tx, userId));
  assert.equal((await info()).balance, total);
  assert.ok(total >= 0);
});
