/** CosmoCoin ledger and wallet endpoints. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { CC_OPENING_DEPOSIT, formatCC, parseCC, type WalletView } from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { users } from './db/schema.js';
import { WalletError, entriesTotal, openAccount, post, walletView } from './wallet/ledger.js';

const email = `wallet-${Date.now()}@enterprise.test`;
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
let userId = 0;

before(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password: 'password123' } });
  assert.equal(res.statusCode, 200);
  cookie = String(res.headers['set-cookie']).split(';')[0]!;
  userId = (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
});
after(async () => {
  await db.delete(users).where(eq(users.email, email));
  await app.close();
  await pool.end();
});

test('formatCC and parseCC', () => {
  assert.equal(formatCC(123450), 'CC 1,234.50');
  assert.equal(formatCC(-5), '−CC 0.05');
  assert.equal(formatCC(1200, { signed: true }), '+CC 12.00');
  assert.equal(parseCC('12.5'), 1250);
  assert.equal(parseCC('-3'), -300);
  assert.equal(parseCC('1.234'), null);
  assert.equal(parseCC('abc'), null);
});

test('wallet endpoints require a session', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/wallet' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/wallet/open', payload: {} })).statusCode, 401);
});

test('no account until opened; opening credits the deposit once', async () => {
  const none = (await app.inject({ method: 'GET', url: '/api/wallet', headers: { cookie } })).json() as WalletView;
  assert.equal(none.account, null);
  await assert.rejects(db.transaction((tx) => post(tx, userId, { amount: 100, kind: 'adjustment' })), WalletError);

  const open = await app.inject({ method: 'POST', url: '/api/wallet/open', headers: { cookie }, payload: {} });
  const v = open.json() as WalletView;
  assert.equal(v.account?.balance, CC_OPENING_DEPOSIT);
  assert.match(v.account!.number, /^\d{4}-\d{4}-\d{4}$/);
  assert.equal(v.entries.length, 1);
  assert.equal(v.entries[0]!.kind, 'opening');

  const again = (await app.inject({ method: 'POST', url: '/api/wallet/open', headers: { cookie }, payload: {} })).json() as WalletView;
  assert.equal(again.account?.number, v.account!.number);
  assert.equal(again.account?.balance, CC_OPENING_DEPOSIT);
  assert.equal(again.entries.length, 1);
});

test('postings: refs are idempotent, overdrafts are refused, bad amounts rejected', async () => {
  const first = await db.transaction((tx) => post(tx, userId, { amount: -2500, kind: 'adjustment', memo: 'x', ref: 'r1' }));
  const dup = await db.transaction((tx) => post(tx, userId, { amount: -2500, kind: 'adjustment', ref: 'r1' }));
  assert.equal(dup.duplicate, true);
  assert.equal(dup.entry.id, first.entry.id);

  const v = await db.transaction((tx) => walletView(tx, userId));
  assert.equal(v.account!.balance, CC_OPENING_DEPOSIT - 2500);
  await assert.rejects(db.transaction((tx) => post(tx, userId, { amount: -(v.account!.balance + 1), kind: 'adjustment' })), /Insufficient funds/);
  for (const amount of [0, 1.5, Number.NaN, 1e12]) {
    await assert.rejects(db.transaction((tx) => post(tx, userId, { amount, kind: 'adjustment' })), WalletError);
  }
  await assert.rejects(db.transaction((tx) => post(tx, userId, { amount: 1, kind: 'nope' as 'adjustment' })), WalletError);
});

test('concurrent debits never overdraw, and the balance matches the statement', async () => {
  const bal = (await db.transaction((tx) => walletView(tx, userId))).account!.balance;
  const each = Math.floor(bal / 3) + 1; // only two of five can succeed
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => db.transaction((tx) => post(tx, userId, { amount: -each, kind: 'adjustment' }))),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 2);
  const after = (await db.transaction((tx) => walletView(tx, userId))).account!.balance;
  assert.equal(after, bal - 2 * each);
  assert.equal(await db.transaction((tx) => entriesTotal(tx, userId)), after);
});

test('statement pages newest first', async () => {
  await db.transaction(async (tx) => {
    for (let i = 0; i < 60; i++) await post(tx, userId, { amount: 1, kind: 'adjustment', memo: `p${i}` });
  });
  const p1 = (await app.inject({ method: 'GET', url: '/api/wallet', headers: { cookie } })).json() as WalletView;
  assert.equal(p1.entries.length, 50);
  assert.equal(p1.more, true);
  assert.equal(p1.entries[0]!.memo, 'p59');
  const last = p1.entries.at(-1)!.id;
  const p2 = (await app.inject({ method: 'GET', url: `/api/wallet?before=${last}`, headers: { cookie } })).json() as WalletView;
  assert.ok(p2.entries.every((e) => e.id < last));
  assert.equal(p2.more, false);
});

test('openAccount is safe to call on an open account', async () => {
  const a = await db.transaction((tx) => openAccount(tx, userId));
  assert.equal(a.balance, await db.transaction((tx) => entriesTotal(tx, userId)));
});
