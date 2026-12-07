/** Ship parts through the real command layer and resolver: effects on trips, wear, and yard service. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { readParts } from '@enterprise/shared';
import { db, pool, runMigrations } from './db/client.js';
import { deposits, haulQueue, jobs, outposts, ships, systems, users, worlds } from './db/schema.js';
import { executeCommand } from './commands/index.js';
import { foundCompany, lockCompany, resolveCompany } from './game/engine.js';
import { dayMs } from './game/time.js';

let userId = 0;
after(async () => {
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await pool.end();
});

const cmd = async (line: string) => {
  const r = await executeCommand(userId, line);
  return { ...r, text: r.output.join('\n') };
};

test('worn parts slow and cost trips, trips wear parts, and the yard fixes them', async () => {
  await runMigrations();
  const [u] = await db.insert(users).values({ email: `parts-${Date.now()}@enterprise.test`, passwordHash: 'x' }).returning();
  userId = u!.id;
  const t0 = new Date();
  const c = await db.transaction((tx) => foundCompany(tx, userId, 'Parts Testing Co', t0));
  const [sys] = await db.select().from(systems).where(eq(systems.companyId, c.id));
  const [w] = await db.select().from(worlds).where(eq(worlds.systemId, sys!.id));
  const [d] = await db.select().from(deposits).where(eq(deposits.worldId, w!.id));
  await db.update(deposits).set({ claimedBy: c.id }).where(eq(deposits.id, d!.id));
  await db.insert(outposts).values({ companyId: c.id, depositId: d!.id, handle: 'outpost-1', status: 'active', capacity: 600, storage: 500, lastExtractAt: t0 });
  const shipRow = async () => (await db.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, 'ship-1'))))[0]!;
  const haulJob = async () => (await db.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running'))))[0]!;

  // A healthy trip, for comparison.
  let r = await cmd('haul ship-1 outpost-1 station-alpha');
  assert.ok(r.ok, r.text);
  const healthy = await haulJob();
  await db.update(jobs).set({ status: 'done' }).where(eq(jobs.id, healthy.id));
  await db.update(ships).set({ status: 'idle', location: 'station-alpha', cargo: {} }).where(eq(ships.companyId, c.id));

  // Worn engines and reactor: slower first leg, dearer fuel, smaller usable hold.
  await db.update(ships).set({ parts: { engines: { c: 35, max: 100 }, reactor: { c: 35, max: 100 }, hold: { c: 0, max: 100 } } }).where(eq(ships.id, (await shipRow()).id));
  assert.match((await cmd('ship ship-1')).text, /Engines +35% +100% +legs \+30%/);
  r = await cmd('haul ship-1 outpost-1 station-alpha');
  assert.ok(r.ok, r.text);
  const worn = await haulJob();
  assert.ok(worn.cost > healthy.cost * 1.35, `fuel ${worn.cost} vs ${healthy.cost}`);
  assert.ok(worn.endAt.getTime() - worn.startAt.getTime() > healthy.endAt.getTime() - healthy.startAt.getTime());

  // Busy ships can't be serviced.
  assert.match((await cmd('repair ship-1 engines')).text, /busy/);

  // Finish the trip: half the hold loaded, parts worn, condition kept in sync.
  await db.transaction(async (tx) => { await lockCompany(tx, c.id); await resolveCompany(tx, c.id, new Date(t0.getTime() + dayMs() / 4)); });
  let s = await shipRow();
  assert.equal(s.status, 'idle');
  const [done] = await db.select().from(jobs).where(eq(jobs.id, worn.id));
  assert.equal(Object.values((done!.result as { delivered: Record<string, number> }).delivered).reduce((a, b) => a + b, 0), 75, 'broken hold carries half');
  const p = readParts(s.parts, 'hauler');
  assert.ok(p.engines.c < 35 && p.hull.c < 100, 'trip wore the parts');
  assert.ok(s.condition < 100);

  // Service: pay, go into the yard, queued trips wait, then everything comes back.
  r = await cmd('restore ship-1 all');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /in the yard at station-alpha/);
  assert.equal((await shipRow()).status, 'busy');
  r = await cmd('haul ship-1 outpost-1 station-alpha');
  assert.ok(r.prompt, 'a ship in the yard offers to queue');
  assert.ok((await cmd(r.prompt!.yes)).ok);
  assert.equal((await db.select().from(haulQueue).where(eq(haulQueue.shipId, s.id))).length, 1);

  const svc = await haulJob();
  assert.equal(svc.type, 'service');
  await db.transaction(async (tx) => { await lockCompany(tx, c.id); await resolveCompany(tx, c.id, new Date(svc.endAt.getTime() + 1)); });
  s = await shipRow();
  const fixed = readParts(s.parts, 'hauler');
  assert.equal(fixed.engines.c, 100);
  assert.equal(fixed.reactor.c, 100);
  assert.equal(fixed.hold.c, 100);
  assert.equal(s.condition, 100);
  assert.equal(s.status, 'busy', 'the queued trip started when the ship left the yard');
  assert.equal((await db.select().from(haulQueue).where(eq(haulQueue.shipId, s.id))).length, 0);

  // A broken critical part grounds the ship; replace is one part at a time and refuses new parts.
  await db.update(jobs).set({ status: 'done' }).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running')));
  await db.update(ships).set({ status: 'idle', location: 'station-alpha', cargo: {}, parts: { hull: { c: 0, max: 80 } } }).where(eq(ships.id, s.id));
  assert.match((await cmd('haul ship-1 outpost-1 station-alpha')).text, /grounded: hull at 0%/);
  assert.equal((await cmd('replace ship-1 all')).ok, false);
  assert.match((await cmd('replace ship-1 engines')).text, /already new/);
  assert.match((await cmd('repair ship-1 warp-drive')).text, /Unknown part/);
  r = await cmd('repair ship-1 hull');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /Hull: -> 48% \(max 77%\)/);
});
