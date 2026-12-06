/**
 * Integration test against the Docker Postgres. Drives the real resolver
 * forward in simulated time: found -> overspend -> overdraft -> bankruptcy -> restart.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { db, pool, runMigrations } from './db/client.js';
import { companies, companyHistory, jobs, users } from './db/schema.js';
import { activeCompany, foundCompany, lockCompany, resolveCompany } from './game/engine.js';
import { spend } from './game/finance.js';
import { dayMs } from './game/time.js';

const email = `test-${Date.now()}@enterprise.test`;
let userId = 0;

after(async () => {
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await pool.end();
});

test('a company that cannot pay its bills goes bankrupt, and the user can start again', async () => {
  await runMigrations();
  const [u] = await db.insert(users).values({ email, passwordHash: 'x' }).returning();
  userId = u!.id;
  const t0 = new Date();

  const company = await db.transaction((tx) => foundCompany(tx, userId, 'Doomed Ventures', t0));
  assert.equal(company.credits, 25_000);

  // Spend down to the edge of the credit limit (B rating: -5,000).
  await db.transaction((tx) => spend(tx, company.id, 29_900, 'Ill-advised yacht', t0));

  // One day of bills pushes us past the limit: overdraft starts.
  const day1 = new Date(t0.getTime() + dayMs() + 1);
  await db.transaction(async (tx) => { await lockCompany(tx, company.id); await resolveCompany(tx, company.id, day1); });
  let c = (await db.select().from(companies).where(eq(companies.id, company.id)))[0]!;
  assert.equal(c.status, 'active');
  assert.ok(c.credits < -5_000, `expected overdraft, got ${c.credits}`);
  assert.ok(c.insolventSince, 'insolvency clock should be running');

  // 24 game hours later with no recovery: liquidation.
  const day3 = new Date(t0.getTime() + 3 * dayMs());
  await db.transaction(async (tx) => { await lockCompany(tx, company.id); await resolveCompany(tx, company.id, day3); });
  c = (await db.select().from(companies).where(eq(companies.id, company.id)))[0]!;
  assert.equal(c.status, 'bankrupt');

  const history = await db.select().from(companyHistory).where(eq(companyHistory.userId, userId));
  assert.equal(history.length, 1);
  assert.equal(history[0]!.companyName, 'Doomed Ventures');

  // Clean restart.
  const fresh = await db.transaction(async (tx) => {
    assert.equal(await activeCompany(tx, userId), null);
    return foundCompany(tx, userId, undefined, day3);
  });
  assert.equal(fresh.status, 'active');
  assert.notEqual(fresh.id, company.id);
});

test('resolving twice is idempotent', async () => {
  const c = await db.transaction(async (tx) => activeCompany(tx, userId));
  assert.ok(c);
  // A job already due: the first resolve finishes it, the second finds nothing.
  const now = new Date(c.foundedAt.getTime() + 1000);
  await db.insert(jobs).values({
    companyId: c.id, type: 'build', actor: 'outpost-x', startAt: c.foundedAt, endAt: now, seed: 1,
    params: { outpostId: -1, outpost: 'outpost-x', deposit: 'n/a' },
  });
  const run = () => db.transaction(async (tx) => { await lockCompany(tx, c.id); return resolveCompany(tx, c.id, now); });
  const first = await run();
  const second = await run();
  assert.equal(first, 1);
  assert.equal(second, 0);
});
