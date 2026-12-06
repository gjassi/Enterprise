import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { companies, devSettings, jobs, outposts, priceEvents } from '../db/schema.js';
import { lockCompany, resolveCompany } from './engine.js';
import { GameError } from './errors.js';
import { MAX_SCALE, MIN_SCALE, clampScale, getScale, syncScale } from './time.js';

export const devToolsEnabled = () => process.env.DEV_TOOLS === 'true' && process.env.NODE_ENV !== 'production';

/**
 * Change the game speed for everyone without a jump in game time. Everything
 * due is resolved at the old speed first, then every live timer is rescaled
 * around "now": elapsed game time stays elapsed, remaining game time stays
 * remaining, it just passes faster or slower in real time.
 */
export async function setTimeScale(requested: number): Promise<{ from: number; to: number }> {
  if (!devToolsEnabled()) throw new GameError('The time multiplier can only be changed with DEV_TOOLS=true.');
  if (!Number.isFinite(requested) || requested < MIN_SCALE || requested > MAX_SCALE) {
    throw new GameError(`Time multiplier must be between ${MIN_SCALE} and ${MAX_SCALE}.`);
  }
  const to = clampScale(requested);
  return db.transaction(async (tx) => {
    const now = new Date();
    // Serialize multiplier changes, then lock every active company.
    await tx.execute(sql`select pg_advisory_xact_lock(3, 0)`);
    const active = await tx.select({ id: companies.id }).from(companies).where(eq(companies.status, 'active')).orderBy(asc(companies.id));
    for (const { id } of active) await lockCompany(tx, id);
    const from = await syncScale(tx);
    for (const { id } of active) await resolveCompany(tx, id, now);
    if (from === to) return { from, to };

    // f converts a real span at the old speed into the real span at the new speed.
    const f = from / to;
    const n = sql`${now.toISOString()}::timestamptz`;
    const before = (col: unknown) => sql`${n} - (${n} - ${col}) * ${f}::float8`;
    const after = (col: unknown) => sql`${n} + (${col} - ${n}) * ${f}::float8`;

    await tx.update(jobs).set({ startAt: before(jobs.startAt), endAt: after(jobs.endAt) }).where(eq(jobs.status, 'running'));
    await tx.update(companies)
      .set({ foundedAt: before(companies.foundedAt), lastBilledAt: before(companies.lastBilledAt) })
      .where(eq(companies.status, 'active'));
    await tx.update(companies).set({ insolventSince: before(companies.insolventSince) })
      .where(and(eq(companies.status, 'active'), isNotNull(companies.insolventSince)));
    await tx.update(outposts).set({ lastExtractAt: before(outposts.lastExtractAt) }).where(isNotNull(outposts.lastExtractAt));
    // Price events: past parts shrink/stretch behind now, future parts ahead of it.
    await tx.update(priceEvents).set({
      startAt: sql`case when ${priceEvents.startAt} <= ${n} then ${before(priceEvents.startAt)} else ${after(priceEvents.startAt)} end`,
      endAt: after(priceEvents.endAt),
    }).where(gt(priceEvents.endAt, now));

    await tx.insert(devSettings).values({ key: 'time_scale', value: String(to) })
      .onConflictDoUpdate({ target: devSettings.key, set: { value: String(to) } });
    await syncScale(tx);
    return { from, to };
  });
}

export { getScale };
