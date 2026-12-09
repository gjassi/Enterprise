/** Halting Bureau endpoints: filing, paying once, cooldowns, golf tiers. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { CC_OPENING_DEPOSIT, CC_UNITS, haltingCase, type FilingResult, type GolfCase, type HaltingStatus } from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { users } from './db/schema.js';
import { entriesTotal } from './wallet/ledger.js';

const email = `bureau-${Date.now()}@enterprise.test`;
let app: Awaited<ReturnType<typeof buildApp>>;
let cookie = '';
let userId = 0;

before(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password: 'password123' } });
  cookie = String(res.headers['set-cookie']).split(';')[0]!;
  userId = (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
});
after(async () => {
  await db.delete(users).where(eq(users.email, email));
  await app.close();
  await pool.end();
});

const file = (payload: object) => app.inject({ method: 'POST', url: '/api/halting/file', headers: { cookie }, payload });

test('filing needs a CosmoBank account', async () => {
  const res = await file({ id: 'intake', answer: '18' });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /CosmoBank/);
  const s = (await app.inject({ method: 'GET', url: '/api/halting', headers: { cookie } })).json() as HaltingStatus;
  assert.equal(s.balance, null);
});

test('a right answer pays once; a wrong one closes the case for a while', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/api/wallet/open', headers: { cookie } })).statusCode, 200);

  const wrong = await file({ id: 'triangle', answer: '12' });
  assert.equal((wrong.json() as FilingResult).verdict, 'rejected');
  assert.equal((await file({ id: 'triangle', answer: '500000000500000000' })).statusCode, 429);

  const ok = (await file({ id: 'intake', answer: ' 18 ' })).json() as FilingResult;
  assert.equal(ok.verdict, 'accepted');
  assert.equal(ok.paid, 2 * CC_UNITS);
  assert.deepEqual(ok.status.solved, ['intake']);
  const again = (await file({ id: 'intake', answer: '18' })).json() as FilingResult;
  assert.equal(again.paid, 0);
  assert.equal(again.status.balance, CC_OPENING_DEPOSIT + 2 * CC_UNITS);

  assert.equal((await file({ id: 'intake', answer: 'lots' })).statusCode, 400);
  assert.equal((await file({ id: 'nope', answer: '1' })).statusCode, 404);
});

test('the open problem pays only for humility', async () => {
  const noted = (await file({ id: 'conjecture', answer: 'halts' })).json() as FilingResult;
  assert.equal(noted.verdict, 'noted');
  assert.equal(noted.paid, 0);
  const paid = (await file({ id: 'conjecture', answer: 'unknown' })).json() as FilingResult;
  assert.equal(paid.paid, 5 * CC_UNITS);
});

test('golf pays every tier reached, once each', async () => {
  const c = haltingCase('transfer') as GolfCase;
  const loose = (await file({ id: 'transfer', source: 'l: JZ B o\nDEC B\nINC A\nJZ C l\nJMP l\nJMP l\no: OUT A' })).json() as FilingResult;
  assert.equal(loose.length, 7);
  assert.equal(loose.paid, c.tiers[0]!.pay * CC_UNITS);
  assert.equal(loose.status.golf.transfer, 0);

  const best = (await file({ id: 'transfer', source: 'l: JZ B o\nDEC B\nINC A\nJMP l\no: OUT A' })).json() as FilingResult;
  assert.equal(best.paid, (c.tiers[1]!.pay + c.tiers[2]!.pay) * CC_UNITS);
  assert.equal(best.status.golf.transfer, 2);
  assert.equal(((await file({ id: 'transfer', source: 'l: JZ B o\nDEC B\nINC A\nJMP l\no: OUT A' })).json() as FilingResult).paid, 0);

  const bad = (await file({ id: 'transfer', source: 'OUT A' })).json() as FilingResult;
  assert.equal(bad.verdict, 'rejected');
  assert.ok(bad.failures!.length > 0);
  assert.equal((await file({ id: 'transfer', source: 'JUMP' })).statusCode, 400);

  const total = await db.transaction((tx) => entriesTotal(tx, userId));
  assert.equal(total, bad.status.balance);
});
