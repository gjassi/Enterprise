/** Queued and multi-stop hauls, driven through the real command layer and resolver. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, like } from 'drizzle-orm';
import { db, pool, runMigrations } from './db/client.js';
import { deposits, haulQueue, inventory, jobs, messages, outposts, ships, systems, users, worlds } from './db/schema.js';
import { executeCommand } from './commands/index.js';
import { foundCompany, lockCompany, resolveCompany } from './game/engine.js';
import { dayMs } from './game/time.js';

let userId = 0;
let companyId = 0;
after(async () => {
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await pool.end();
});

const cmd = async (line: string) => {
  const r = await executeCommand(userId, line);
  return { ...r, text: r.output.join('\n') };
};

test('queue haul: starts when free, queues FIFO, removes by number, runs multi-stop trips', async () => {
  await runMigrations();
  const [u] = await db.insert(users).values({ email: `hauls-${Date.now()}@enterprise.test`, passwordHash: 'x' }).returning();
  userId = u!.id;
  const t0 = new Date();
  const c = await db.transaction((tx) => foundCompany(tx, userId, 'Queue Logistics', t0));
  companyId = c.id;

  // Two ready outposts with ore waiting, on different worlds.
  const [sys] = await db.select().from(systems).where(eq(systems.companyId, c.id));
  const ws = await db.select().from(worlds).where(eq(worlds.systemId, sys!.id));
  const deps = [];
  for (const w of ws.slice(0, 2)) deps.push((await db.select().from(deposits).where(eq(deposits.worldId, w.id)))[0]!);
  for (const [i, d] of deps.entries()) {
    await db.update(deposits).set({ claimedBy: c.id }).where(eq(deposits.id, d.id));
    await db.insert(outposts).values({ companyId: c.id, depositId: d.id, handle: `outpost-${i + 1}`, status: 'active', capacity: 600, storage: 100, lastExtractAt: t0 });
  }

  let r = await cmd('queue haul ship-1 outpost-1, outpost-2 station-alpha');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /free, so the trip starts now/);

  // A busy ship offers to queue instead; nothing is queued until the operator says yes.
  r = await cmd('haul ship-1 outpost-1 station-alpha');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /ship-1 is busy/);
  assert.deepEqual(r.prompt, { question: 'Queue this trip for ship-1 (outpost-1 -> station-alpha)? (y/n)', yes: 'queue haul ship-1 outpost-1 station-alpha' });
  assert.equal((await db.select().from(haulQueue).where(eq(haulQueue.companyId, c.id))).length, 0);

  assert.match((await cmd('queue haul ship-1 outpost-2 station-alpha')).text, /position 1/);
  assert.match((await cmd('queue haul ship-1 outpost-1 station-alpha')).text, /position 2/);
  assert.match((await cmd('queue haul ship-1 outpost-1,outpost-2 station-alpha')).text, /position 3/);

  r = await cmd('queue remove ship-1 1');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /Removed #1.*outpost-2 -> station-alpha/);
  assert.equal((await cmd('queue remove ship-1 9')).ok, false);

  r = await cmd('queue ship-1');
  assert.match(r.text, /now {2}outpost-1 -> outpost-2 -> station-alpha/);
  assert.match(r.text, / {2}1 {2}outpost-/);
  r = await cmd('queue');
  assert.match(r.text, /ship-1 +busy +outpost-1,outpost-2 -> station-alpha +\d/);


  // Fast-forward: every queued trip runs back to back.
  const later = new Date(t0.getTime() + dayMs() / 2);
  await db.transaction(async (tx) => { await lockCompany(tx, c.id); await resolveCompany(tx, c.id, later); });

  const remaining = await db.select().from(haulQueue).where(eq(haulQueue.companyId, c.id));
  assert.equal(remaining.length, 0);
  const deliveries = await db.select().from(messages).where(and(eq(messages.companyId, c.id), like(messages.subject, 'Delivery:%')));
  const skipped = await db.select().from(messages).where(and(eq(messages.companyId, c.id), like(messages.subject, '%skipped%')));
  // 1 trip started at once + 3 queued - 1 removed = 3 trips run.
  assert.equal(skipped.length, 0);
  assert.equal(deliveries.length, 3);

  // First trip: 100 units at outpost-1, then topped up to the 150-unit hold at outpost-2.
  const [first] = await db.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.type, 'haul'))).orderBy(jobs.id).limit(1);
  const delivered = (first!.result as { delivered: Record<string, number> }).delivered;
  assert.equal(Object.values(delivered).reduce((a, b) => a + b, 0), 150);

  const [ship] = await db.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, 'ship-1')));
  assert.equal(ship!.status, 'idle');
  assert.deepEqual(ship!.cargo, {});
  const held = await db.select().from(inventory).where(eq(inventory.companyId, c.id));
  assert.ok(held.reduce((n, h) => n + h.qty, 0) > 150, 'several trips worth of ore delivered');
});

test('a leading count repeats trips, and a busy haul asks before queueing them', async () => {
  const [ship] = await db.select().from(ships).where(and(eq(ships.companyId, companyId), eq(ships.handle, 'ship-1')));
  const queueLen = async () => (await db.select().from(haulQueue).where(eq(haulQueue.shipId, ship!.id))).length;

  let r = await cmd('3 queue haul ship-1 outpost-1 station-alpha');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /free, so the first trip starts now/);
  assert.match(r.text, /Queued 2 trips for ship-1 at positions 1-2/);

  r = await cmd('2 haul ship-1 outpost-1 station-alpha');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /busy with 2 trip\(s\) already queued/);
  assert.equal(r.prompt?.yes, '2 queue haul ship-1 outpost-1 station-alpha');
  assert.match(r.prompt!.question, /^Queue 2 trips for ship-1/);
  assert.equal(await queueLen(), 2, 'asking queues nothing');
  assert.match((await cmd(r.prompt!.yes)).text, /Queued 2 trips for ship-1 at positions 3-4/);
  assert.equal(await queueLen(), 4);

  // No question about a trip that could never run.
  r = await cmd('haul ship-1 outpost-9 station-alpha');
  assert.equal(r.ok, false);
  assert.equal(r.prompt, undefined);

  for (const bad of ['3 fleet buy hauler', '3 queue ship-1', '0 queue haul ship-1 outpost-1 station-alpha', '21 haul ship-1 outpost-1 station-alpha']) {
    r = await cmd(bad);
    assert.equal(r.ok, false, bad);
  }
  assert.equal(await queueLen(), 4);
  assert.match((await cmd('queue clear ship-1')).text, /Cleared 4/);
});
