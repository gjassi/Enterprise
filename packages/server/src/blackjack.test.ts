/** Nebula Blackjack endpoints: hidden cards, money at each step, refusals, shoe top-up and resuming. */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  BJ_SHOE_SIZE, BJ_TOPUP_AT, CC_OPENING_DEPOSIT, CC_UNITS, Rng, bjCard, freshShoe, rngRandInt, type BjView, type WalletView,
} from '@enterprise/shared';
import { buildApp } from './app.js';
import { db, pool, runMigrations } from './db/client.js';
import { blackjackTables, users } from './db/schema.js';
import { entriesTotal } from './wallet/ledger.js';

const email = `blackjack-${Date.now()}@enterprise.test`;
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

type Rank = Parameters<typeof bjCard>[0];
/** Stack the shoe: these ranks on top (deal order player, dealer up, player, dealer hole, then draws), a seeded shoe below. */
async function stackShoe(ranks: Rank[], filler = BJ_SHOE_SIZE) {
  const shoe = [...ranks.map((r, i) => bjCard(r, i % 2 ? 'orbit' : 'core')), ...freshShoe(rngRandInt(new Rng(2026))).slice(0, filler)];
  await db.insert(blackjackTables).values({ userId, shoe, round: null })
    .onConflictDoUpdate({ target: blackjackTables.userId, set: { shoe, round: null } });
  return shoe;
}

const get = async () => (await app.inject({ method: 'GET', url: '/api/nebula/blackjack', headers: { cookie } })).json() as BjView;
const deal = (chip: unknown, stack: unknown = 1) =>
  app.inject({ method: 'POST', url: '/api/nebula/blackjack/deal', headers: { cookie }, payload: { chip, stack } });
async function act(action: string, step?: number) {
  return app.inject({ method: 'POST', url: '/api/nebula/blackjack/action', headers: { cookie }, payload: { action, step } });
}
const ok = async (p: ReturnType<typeof deal>) => {
  const r = await p;
  assert.equal(r.statusCode, 200, r.body);
  return r.json() as BjView;
};
const balance = async () => (await get()).balance!;
async function setBalance(units: number) {
  const b = await balance();
  if (b !== units) await app.inject({ method: 'POST', url: '/api/wallet/adjust', headers: { cookie }, payload: { amount: units - b, memo: 'test' } });
  assert.equal(await balance(), units);
}
const ledgerMatches = async () => assert.equal(await db.transaction((tx) => entriesTotal(tx, userId)), await balance());

test('needs a session and a CosmoBank account', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/nebula/blackjack' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/nebula/blackjack/deal', payload: { chip: 1 } })).statusCode, 401);
  const v = await get();
  assert.equal(v.balance, null);
  assert.equal(v.round, null);
  const r = await deal(1);
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /CosmoBank account/);
});

test('only chips, one or two of them, can be bet', async () => {
  await app.inject({ method: 'POST', url: '/api/wallet/open', headers: { cookie }, payload: {} });
  for (const [chip, stack] of [[0, 1], [2, 1], [100, 1], ['5x', 1], [5, 3], [5, 0], [25, 1.5]] as const) {
    assert.equal((await deal(chip, stack)).statusCode, 400, `${chip} × ${stack}`);
  }
  assert.equal(await balance(), CC_OPENING_DEPOSIT);
});

test('the browser never sees the hole card or the shoe', async () => {
  await stackShoe(['9', '7', '5', 'K']);
  const v = await ok(deal(5));
  assert.equal(v.round!.phase, 'player');
  assert.deepEqual(v.round!.dealer, [bjCard('7', 'orbit'), null]);
  const hole = v.events.find((e) => e.t === 'card' && e.to === 'dealer' && e.down);
  assert.deepEqual(hole, { t: 'card', to: 'dealer', card: null, down: true });
  assert.equal((await get()).round!.dealer[1], null, 'still hidden on reload');
  assert.ok(!('shoe' in v));
  assert.equal(v.shoeLeft, BJ_SHOE_SIZE);
  assert.deepEqual(v.round!.allowed, { hit: true, stand: true, double: true, split: false });
  assert.equal(v.balance, CC_OPENING_DEPOSIT - 5 * CC_UNITS, 'the bet is taken at the deal');
  const done = (await act('stand')).json() as BjView; // 14 v 17
  assert.equal(done.round!.phase, 'settled');
  assert.deepEqual(done.round!.dealer, [bjCard('7', 'orbit'), bjCard('K', 'orbit')]);
  assert.deepEqual(done.events.map((e) => e.t), ['reveal', 'settle']);
  assert.equal(done.round!.hands[0]!.outcome, 'lose');
  assert.equal(done.balance, CC_OPENING_DEPOSIT - 5 * CC_UNITS);
  await ledgerMatches();
});

test('blackjack pays 3:2 at once; a win 1:1; a push returns the bet', async () => {
  await setBalance(100 * CC_UNITS);
  await stackShoe(['A', '9', 'K', '7']);
  let v = await ok(deal(5));
  assert.equal(v.round!.phase, 'settled');
  assert.equal(v.round!.hands[0]!.outcome, 'blackjack');
  assert.equal(v.balance, 107.5 * CC_UNITS);

  await stackShoe(['10', '9', '9', '8']); // 19 v 17
  v = await ok(deal(10, 2));
  assert.equal(v.balance, 87.5 * CC_UNITS);
  v = (await act('stand')).json();
  assert.equal(v.round!.hands[0]!.outcome, 'win');
  assert.equal(v.balance, 127.5 * CC_UNITS);

  await stackShoe(['10', '9', '8', '9']); // 18 v 18
  await ok(deal(1));
  v = (await act('stand')).json();
  assert.equal(v.round!.hands[0]!.outcome, 'push');
  assert.equal(v.balance, 127.5 * CC_UNITS);

  const w = (await app.inject({ method: 'GET', url: '/api/wallet', headers: { cookie } })).json() as WalletView;
  assert.equal(w.entries[0]!.kind, 'blackjack');
  assert.match(w.entries[0]!.memo, /^paid CC 1\.00 \(push\)/);
  assert.match(w.entries[1]!.memo, /^bet 1$/);
  await ledgerMatches();
});

test('dealer peek: a dealer blackjack ends the round and takes only the opening bet', async () => {
  await setBalance(100 * CC_UNITS);
  await stackShoe(['9', 'A', '9', 'K']);
  let v = await ok(deal(25));
  assert.deepEqual(v.events.find((e) => e.t === 'peek'), { t: 'peek', blackjack: true });
  assert.equal(v.round!.phase, 'settled');
  assert.deepEqual(v.round!.dealer, [bjCard('A', 'orbit'), bjCard('K', 'orbit')]);
  assert.equal(v.balance, 75 * CC_UNITS);
  // Player blackjack against it pushes.
  await stackShoe(['A', 'K', 'Q', 'A']);
  v = await ok(deal(25));
  assert.equal(v.round!.hands[0]!.outcome, 'push');
  assert.equal(v.balance, 75 * CC_UNITS);
  // No dealer blackjack: the peek shows and play goes on with the hole hidden.
  await stackShoe(['9', 'K', '9', '7']);
  v = await ok(deal(1));
  assert.deepEqual(v.events.find((e) => e.t === 'peek'), { t: 'peek', blackjack: false });
  assert.equal(v.round!.dealer[1], null);
  await act('stand');
});

test('split and double are debited as they happen, then settled together', async () => {
  await setBalance(100 * CC_UNITS);
  // 8,8 v 6 + 10. Split: hand 1 gets 3 and doubles (K = 21); hand 2 gets 9 (17), stands. Dealer draws 7: 23.
  await stackShoe(['8', '6', '8', '10', '3', 'K', '9', '7']);
  let v = await ok(deal(10));
  assert.equal(v.round!.allowed.split, true);
  v = (await act('split', v.round!.step)).json();
  assert.equal(v.balance, 80 * CC_UNITS);
  assert.deepEqual(v.events.map((e) => e.t), ['split', 'card']);
  v = (await act('double', v.round!.step)).json();
  assert.equal(v.balance, 70 * CC_UNITS);
  assert.equal(v.round!.active, 1);
  assert.equal(v.round!.hands[1]!.cards.length, 2);
  v = (await act('stand', v.round!.step)).json();
  assert.deepEqual(v.round!.hands.map((h) => [h.bet, h.outcome]), [[20, 'win'], [10, 'win']]);
  assert.equal(v.balance, 130 * CC_UNITS);
  await ledgerMatches();
});

test('split cap of four hands, split aces, ten-value splits over the API', async () => {
  await setBalance(100 * CC_UNITS);
  await stackShoe(['8', '7', '8', '10', '8', '8', '8', '2', '10', '10', '10', '10']);
  await ok(deal(1));
  for (let k = 0; k < 3; k++) assert.equal((await act('split')).statusCode, 200);
  const r = await act('split');
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /can't split/);
  assert.equal(await balance(), 96 * CC_UNITS);
  await act('hit');
  for (let k = 0; k < 4; k++) await act('stand');
  let v = await get();
  assert.equal(v.round!.phase, 'settled');
  assert.equal(v.balance, 104 * CC_UNITS);

  await stackShoe(['A', '9', 'A', '8', 'A', 'K']);
  await ok(deal(1));
  v = (await act('split')).json();
  assert.equal(v.round!.phase, 'settled');
  assert.deepEqual(v.round!.hands.map((h) => [h.cards.length, h.outcome]), [[2, 'lose'], [2, 'win']]);

  await stackShoe(['K', '9', 'Q', '8', 'A', '9', '10']);
  await ok(deal(1));
  v = (await act('split')).json();
  assert.equal(v.round!.active, 1, 'K + A = 21 stood by itself');
  v = (await act('stand')).json();
  assert.equal(v.round!.hands[0]!.outcome, 'win');
  assert.equal(v.round!.hands[0]!.payout, 2 * CC_UNITS, 'paid 1:1, not as blackjack');
  await ledgerMatches();
});

test('every hand busted: the dealer reveals and draws nothing', async () => {
  await stackShoe(['10', '5', '6', '6', 'K', '9']);
  await ok(deal(1));
  const v = (await act('hit')).json() as BjView;
  assert.equal(v.round!.hands[0]!.outcome, 'bust');
  assert.equal(v.round!.dealer.length, 2);
  assert.deepEqual(v.events.map((e) => e.t), ['card', 'reveal', 'settle']);
});

test('money checks: no bet, split or double the balance cannot cover; never below zero', async () => {
  await setBalance(10 * CC_UNITS);
  let r = await deal(25);
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /Not enough CC/);
  r = await deal(10, 2);
  assert.equal(r.statusCode, 400);

  await stackShoe(['8', '6', '8', '10']);
  await ok(deal(10));
  assert.equal(await balance(), 0);
  r = await act('split');
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /Not enough CC to split/);
  r = await act('double');
  assert.equal(r.statusCode, 400);
  assert.equal(await balance(), 0);
  assert.equal((await get()).round!.hands.length, 1, 'nothing changed');
  const v = (await act('stand')).json() as BjView; // 16 v 16, dealer draws from the seeded shoe
  assert.equal(v.round!.phase, 'settled');
  assert.ok(v.balance! >= 0);
  await ledgerMatches();
});

test('resume: a hand in play survives a reload, refuses a second deal and stale clicks', async () => {
  await setBalance(50 * CC_UNITS);
  await stackShoe(['5', '9', '6', '8', '2', '3', '10']);
  const first = await ok(deal(5));
  const after = await get();
  assert.deepEqual(after.round, first.round);
  assert.deepEqual(after.events, []);
  const again = await deal(5);
  assert.equal(again.statusCode, 409);
  assert.deepEqual((again.json() as { view: BjView }).view.round, first.round);
  // A fresh app (a restart) still has the same hand.
  const app2 = await buildApp({ logger: false });
  const v2 = (await app2.inject({ method: 'GET', url: '/api/nebula/blackjack', headers: { cookie } })).json() as BjView;
  await app2.close();
  assert.deepEqual(v2.round, first.round);

  let v = (await act('hit', first.round!.step)).json() as BjView; // 13
  const stale = await act('hit', first.round!.step);
  assert.equal(stale.statusCode, 409);
  assert.equal((stale.json() as { view: BjView }).view.round!.hands[0]!.cards.length, 3);
  v = (await act('hit', v.round!.step)).json(); // 16
  v = (await act('stand', v.round!.step)).json(); // dealer 17
  assert.equal(v.round!.hands[0]!.outcome, 'lose');
  assert.equal((await act('stand')).statusCode, 409, 'no hand in play');
});

test('the shoe tops up with a fresh shuffled shoe once half is used', async () => {
  await setBalance(50 * CC_UNITS);
  await stackShoe(['10', '9', '9', '8'], BJ_TOPUP_AT - 4); // exactly half a shoe left
  let v = await ok(deal(1));
  assert.equal(v.events[0]!.t, 'shuffle');
  assert.equal(v.shoeLeft, BJ_TOPUP_AT + BJ_SHOE_SIZE - 4);
  assert.deepEqual(v.round!.hands[0]!.cards, [bjCard('10', 'core'), bjCard('9', 'core')], 'cards left are dealt first');
  await act('stand');
  v = await ok(deal(1));
  assert.notEqual(v.events[0]!.t, 'shuffle');
  const [row] = await db.select().from(blackjackTables).where(eq(blackjackTables.userId, userId));
  assert.equal(row!.shoe.length, v.shoeLeft);
});
