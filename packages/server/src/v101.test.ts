/** v1.0.1: saved names, read-only (pinnable) commands, live time multiplier. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { expandVars, isReadOnly, checkVarName } from '@enterprise/shared';
import { db, pool, runMigrations } from './db/client.js';
import { companies, companyHistory, haulQueue, jobs, userVars, users } from './db/schema.js';
import { executeCommand } from './commands/index.js';
import { setTimeScale } from './game/dev.js';
import { getScale } from './game/time.js';

let userId = 0;
let original = 0;
after(async () => {
  if (original) await setTimeScale(original);
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await pool.end();
});
const cmd = async (line: string, readOnly = false) => {
  const r = await executeCommand(userId, line, { readOnly });
  return { ...r, text: r.output.join('\n') };
};

test('expansion handles tokens, comma parts and nesting, but not save lines', () => {
  const vars = { r: 'outpost-1,outpost-2', go: 'haul ship-1 r station-alpha' };
  assert.equal(expandVars('go', vars), 'haul ship-1 outpost-1,outpost-2 station-alpha');
  assert.equal(expandVars('haul ship-1 r,outpost-3 station-alpha', vars), 'haul ship-1 outpost-1,outpost-2,outpost-3 station-alpha');
  assert.equal(expandVars('save x go', vars), 'save x go');
  assert.equal(expandVars('a', { a: 'b', b: 'a' }).length > 0, true); // cycles stop
});

test('reserved names are refused', () => {
  for (const bad of ['haul', 'help', 'pin', 'all', 'iron', 'ship-4', 'outpost-12', 'station-gamma', 'KEPLER-2A', '9lives', 'a b']) {
    assert.ok(checkVarName(bad, [], []), `${bad} should be refused`);
  }
  assert.ok(checkVarName('dup', [], ['DUP']));
  assert.equal(checkVarName('loop1', ['ship-1'], []), null);
});

test('read-only detection', () => {
  for (const ok of ['help', 'vars', 'queue', 'queue ship-1', 'market', 'finance', 'survey list', 'fleet', 'timescale']) assert.ok(isReadOnly(ok), ok);
  for (const no of ['market sell iron all', 'queue haul ship-1 a b', 'finance loan 5', 'messages read', 'save a b', 'timescale 5', 'claim x']) assert.ok(!isReadOnly(no), no);
});

test('save, use, list and unsave through the command layer', async () => {
  await runMigrations();
  const [u] = await db.insert(users).values({ email: `v101-${Date.now()}@enterprise.test`, passwordHash: 'x' }).returning();
  userId = u!.id;
  await cmd('company found Var Testing Co');

  assert.ok((await cmd('save st station-alpha')).ok);
  // Saving over a name asks first and changes nothing until answered.
  const again = await cmd('save st station-beta');
  assert.ok(again.ok, again.text);
  assert.match(again.text, /"st" is already saved as: station-alpha/);
  assert.deepEqual(again.prompt, { question: 'Replace it with: station-beta? (y/n)', yes: 'save -f st station-beta' });
  assert.match((await cmd('vars')).text, /st +station-alpha/);
  assert.match((await cmd(again.prompt!.yes)).text, /Replaced "st" \(was: station-alpha\)/);
  assert.ok((await cmd('save -f st station-alpha')).ok, '-f replaces without asking');
  assert.equal((await cmd('save ship-1 nope')).ok, false, 'entity name refused');
  assert.equal((await cmd('save market nope')).ok, false, 'keyword refused');
  assert.ok((await cmd('save m market st')).ok);

  const listed = await cmd('vars');
  assert.match(listed.text, /st +station-alpha/);
  assert.match(listed.text, /m +market st/);

  // "m" expands to "market st" which expands to "market station-alpha".
  const market = await cmd('m');
  assert.ok(market.ok, market.text);
  assert.match(market.text, /^station-alpha/);
  assert.doesNotMatch(market.text, /station-beta/);

  // Renaming updates the names built from it, so "m" keeps working.
  let r = await cmd('rename st home');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /Updated m to use "home"/);
  assert.match((await cmd('vars')).text, /m +market home/);
  assert.match((await cmd('m')).text, /^station-alpha/);
  assert.equal((await cmd('rename nope x')).ok, false);
  assert.equal((await cmd('rename home m')).ok, false, 'target already saved');
  assert.equal((await cmd('rename home market')).ok, false, 'keyword refused');

  r = await cmd('delete home');
  assert.ok(r.ok, r.text);
  assert.match(r.text, /Deleted "home" \(was: station-alpha\)/);
  assert.match(r.text, /m still uses "home"/);
  assert.ok((await cmd('unsave m')).ok, 'unsave still works');
  assert.equal((await cmd('delete m')).ok, false);
  assert.ok((await cmd('save st station-alpha')).ok, 'kept for the dissolve test below');
});

test('pinned pages may only run read-only commands', async () => {
  assert.ok((await cmd('vars', true)).ok);
  const refused = await cmd('fleet buy probe', true);
  assert.equal(refused.ok, false);
  assert.match(refused.text, /can't be a page/);
});

test('changing the multiplier rescales live timers without moving game time', async () => {
  const [c] = await db.select().from(companies).where(eq(companies.userId, userId));
  original = getScale();
  assert.ok((await cmd('survey send probe-1 ' + (await firstWorld(c!.id)))).ok);
  const [before] = await db.select().from(jobs).where(and(eq(jobs.companyId, c!.id), eq(jobs.status, 'running')));
  const end0 = before!.endAt.getTime();
  const founded0 = c!.foundedAt.getTime();

  // The rescale pivots on its own "now", somewhere in [tA, tB] (it may wait on locks).
  const tA = Date.now();
  const r = await setTimeScale(original * 4);
  const tB = Date.now();
  assert.equal(r.to, original * 4);
  const [afterJob] = await db.select().from(jobs).where(eq(jobs.id, before!.id));
  const [c2] = await db.select().from(companies).where(eq(companies.id, c!.id));
  const within = (v: number, lo: number, hi: number) => v >= Math.min(lo, hi) - 5 && v <= Math.max(lo, hi) + 5;
  // Remaining real time is a quarter of what it was: endAt' = now + (endAt - now) / 4.
  assert.ok(within(afterJob!.endAt.getTime(), tA + (end0 - tA) / 4, tB + (end0 - tB) / 4), 'job end rescaled');
  // Elapsed game time is unchanged: foundedAt' = now - (now - foundedAt) / 4.
  assert.ok(within(c2!.foundedAt.getTime(), tA - (tA - founded0) / 4, tB - (tB - founded0) / 4), 'game clock continuous');
  assert.match((await cmd('timescale')).text, new RegExp(`x${original * 4}`));
});

async function firstWorld(companyId: number) {
  const r = await pool.query(
    'select w.name from worlds w join systems s on s.id = w.system_id where s.company_id = $1 order by w.distance limit 1', [companyId]);
  return r.rows[0].name as string;
}

test('dissolve asks first, then closes the company and allows a fresh start', async () => {
  const [c] = await db.select().from(companies).where(and(eq(companies.userId, userId), eq(companies.status, 'active')));
  assert.ok(c);

  const warn = await cmd('company dissolve');
  assert.ok(warn.ok);
  assert.match(warn.text, /cannot be undone[\s\S]*company dissolve confirm/);
  let [still] = await db.select().from(companies).where(eq(companies.id, c.id));
  assert.equal(still!.status, 'active', 'warning alone changes nothing');

  await cmd('queue haul ship-1 outpost-1 station-alpha'); // may fail (no outpost); queue must end empty either way
  const done = await cmd('company dissolve confirm');
  assert.ok(done.ok, done.text);
  [still] = await db.select().from(companies).where(eq(companies.id, c.id));
  assert.equal(still!.status, 'dissolved');
  const running = await db.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running')));
  assert.equal(running.length, 0, 'running jobs cancelled');
  assert.equal((await db.select().from(haulQueue).where(eq(haulQueue.companyId, c.id))).length, 0);
  const hist = await db.select().from(companyHistory).where(eq(companyHistory.userId, userId));
  assert.ok(hist.some((h) => h.companyName === 'Var Testing Co' && /Voluntarily dissolved/.test(h.cause)));
  assert.ok((await db.select().from(userVars).where(eq(userVars.userId, userId))).length > 0, 'saved names kept');

  assert.equal((await cmd('company dissolve')).ok, false, 'nothing left to dissolve');
  const fresh = await cmd('company found Second Wind Ltd');
  assert.ok(fresh.ok, fresh.text);
  assert.match((await cmd('status')).text, /Second Wind Ltd/);
});
