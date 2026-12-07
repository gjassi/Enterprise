/** Ship maintenance: a docked, idle ship goes into the yard for a timed job, then comes back changed. */
import { and, eq } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { PARTS, PART_SETS, isStationHandle, overall, quote, readParts, type PartId, type ServiceAction, type ServiceQuote } from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import { jobs, ships } from '../db/schema.js';
import { GameError } from './errors.js';
import { spend, type Company } from './finance.js';
import { startNextQueued } from './hauls.js';
import { notify } from './messages.js';
import { gm } from './time.js';

type Ship = typeof ships.$inferSelect;
type Job = typeof jobs.$inferSelect;

export interface ServiceParams { action: ServiceAction; parts: { part: PartId; cost: number; minutes: number }[]; station: string }

/**
 * Quotes for `target` ("all" or one part id) on this ship. "all" skips parts
 * that need nothing; one named part that needs nothing is refused.
 */
export function quotesFor(ship: Ship, action: ServiceAction, target: string): ServiceQuote[] {
  const parts = readParts(ship.parts, ship.class);
  const ids = PART_SETS[ship.class];
  if (!ids.length) throw new GameError(`${ship.handle} has no serviceable parts yet.`);
  if (target === 'all') {
    if (action === 'replace') throw new GameError('Replace one part at a time: replace <ship> <part>.');
    const qs = ids.map((id) => quote(action, id, parts[id]!)).filter((q): q is ServiceQuote => !('refused' in q));
    if (!qs.length) throw new GameError(`Nothing on ${ship.handle} needs a ${action}.`);
    return qs;
  }
  if (!(ids as readonly string[]).includes(target)) throw new GameError(`Unknown part "${target}". Parts: ${ids.join(', ')}, or all.`);
  const q = quote(action, target as PartId, parts[target as PartId]!);
  if ('refused' in q) throw new GameError(q.refused);
  return [q];
}

/** Pay and put the ship in the yard. All quoted parts are worked on in one job; times add up. */
export async function startService(tx: Tx, c: Company, ship: Ship, action: ServiceAction, target: string, at: Date) {
  if (ship.status !== 'idle') throw new GameError(`${ship.handle} is busy. Service it once it's docked and idle.`);
  if (!isStationHandle(ship.location)) throw new GameError(`${ship.handle} must be docked at a station for service (it's at ${ship.location}).`);
  const qs = quotesFor(ship, action, target);
  const cost = qs.reduce((a, q) => a + q.cost, 0);
  const minutes = qs.reduce((a, q) => a + q.minutes, 0);
  const what = qs.map((q) => PARTS[q.part].name.toLowerCase()).join(', ');
  await spend(tx, c.id, cost, `Service: ${action} ${ship.handle} ${what}`, at);
  await tx.update(ships).set({ status: 'busy' }).where(eq(ships.id, ship.id));
  const params: ServiceParams = { action, parts: qs.map((q) => ({ part: q.part, cost: q.cost, minutes: q.minutes })), station: ship.location };
  await tx.insert(jobs).values({
    companyId: c.id, type: 'service', actor: ship.handle, startAt: at, endAt: new Date(at.getTime() + gm(minutes)), cost,
    seed: randomInt(1, 2 ** 31 - 1), params: params as unknown as Record<string, unknown>,
  });
  return { quotes: qs, cost, minutes };
}

/** Apply the work. Parts are re-quoted against their state now, so the result matches the rules even if they changed. */
export async function processService(tx: Tx, c: Company, job: Job) {
  const p = job.params as unknown as ServiceParams;
  const [ship] = await tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, job.actor)));
  if (!ship) {
    await tx.update(jobs).set({ status: 'failed', result: { error: 'ship missing' } }).where(eq(jobs.id, job.id));
    return;
  }
  const parts = readParts(ship.parts, ship.class);
  const lines: string[] = [];
  for (const { part } of p.parts) {
    const before = parts[part];
    if (!before) continue;
    const q = quote(p.action, part, before);
    if ('refused' in q) continue;
    parts[part] = q.after;
    lines.push(`  ${PARTS[part].name}: ${before.c}% -> ${q.after.c}%${q.after.max !== before.max ? ` (max ${before.max}% -> ${q.after.max}%)` : ''}`);
  }
  await tx.update(ships).set({ status: 'idle', parts, condition: overall(parts) }).where(eq(ships.id, ship.id));
  await tx.update(jobs).set({ status: 'done', result: { parts } }).where(eq(jobs.id, job.id));
  const verb = p.action === 'repair' ? 'repaired' : p.action === 'restore' ? 'restored' : 'refitted';
  await notify(tx, c.id, 'success', `${ship.handle} ${verb}`,
    `${ship.handle} is out of the yard at ${p.station}. Overall condition ${overall(parts)}%.\n${lines.join('\n')}`, job.endAt);
  await startNextQueued(tx, c.id, ship.id, job.endAt);
}
