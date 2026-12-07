import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import {
  COMMODITIES, INSOLVENCY_GRACE_MINUTES, RATINGS, SHIP_CLASSES, START, Rng,
  generateCompanyName, generateSystem, type Commodity,
} from '@enterprise/shared';
import { db, type Tx } from '../db/client.js';
import {
  companies, companyHistory, deposits, haulQueue, jobs, loans, outposts, priceEntries,
  ships, stations, surveyReports, systems, worlds,
} from '../db/schema.js';
import { book, dailyCosts, financials, getCompany, type Company } from './finance.js';
import { notify } from './messages.js';
import { dayMs, fmtCr, gm, syncScale } from './time.js';
import { depositHandle, scheduleDayEvents } from './world.js';
import { processHaul } from './hauls.js';
import { processService } from './service.js';

type Job = typeof jobs.$inferSelect;

const LOCK_USER = 1;
const LOCK_COMPANY = 2;

export async function lockUser(tx: Tx, userId: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_USER}, ${userId})`);
}
export async function lockCompany(tx: Tx, companyId: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_COMPANY}, ${companyId})`);
}

export async function activeCompany(tx: Tx, userId: number): Promise<Company | null> {
  const [c] = await tx.select().from(companies).where(and(eq(companies.userId, userId), eq(companies.status, 'active')));
  return c ?? null;
}

/** Worker entry: resolve one company in its own transaction. */
export async function resolveCompanyNow(companyId: number) {
  return db.transaction(async (tx) => {
    await lockCompany(tx, companyId);
    await syncScale(tx);
    return resolveCompany(tx, companyId, new Date());
  });
}

/**
 * Resolve everything due up to `now`, in time order. The same code runs on the
 * worker tick and on login, so offline and online play behave identically.
 * Idempotent: finished jobs are marked done, and billing advances a cursor.
 */
export async function resolveCompany(tx: Tx, companyId: number, now: Date): Promise<number> {
  let steps = 0;
  for (; steps < 20_000; steps++) {
    const c = await getCompany(tx, companyId);
    if (c.status !== 'active') return steps;
    const nextBill = new Date(c.lastBilledAt.getTime() + dayMs());
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.companyId, companyId), eq(jobs.status, 'running'), lte(jobs.endAt, now)))
      .orderBy(asc(jobs.endAt), asc(jobs.id))
      .limit(1);
    const billDue = nextBill <= now;
    if (!job && !billDue) break;
    let at: Date;
    if (job && (!billDue || job.endAt <= nextBill)) {
      at = job.endAt;
      await processJob(tx, c, job);
    } else {
      at = nextBill;
      await bill(tx, c, nextBill);
    }
    if (await checkSolvency(tx, companyId, at)) return steps + 1;
  }
  await checkSolvency(tx, companyId, now);
  return steps;
}

async function processJob(tx: Tx, c: Company, job: Job) {
  const at = job.endAt;
  const p = job.params as Record<string, any>;
  if (job.type === 'survey') {
    const rng = new Rng(job.seed);
    const margin = p.margin as number;
    const deps = await tx.select().from(deposits).where(eq(deposits.worldId, p.worldId)).orderBy(asc(deposits.idx));
    const estimates = deps.map((d) => ({
      depositId: d.id,
      idx: d.idx,
      resource: d.resource,
      estimate: Math.round(d.trueRichness * (1 + rng.range(-margin, margin)) * 100) / 100,
    }));
    await tx.insert(surveyReports).values({ companyId: c.id, worldId: p.worldId, estimates, margin, createdAt: at });
    const [world] = await tx.select().from(worlds).where(eq(worlds.id, p.worldId));
    await tx.update(ships).set({ status: 'idle', location: 'station-alpha' }).where(and(eq(ships.companyId, c.id), eq(ships.handle, job.actor)));
    await finish(tx, job, { deposits: estimates.length });
    const lines = estimates.map((e) => `  ${depositHandle(world!.name, e.idx)}  ${COMMODITIES[e.resource as Commodity].name.padEnd(10)} richness ~${e.estimate.toFixed(2)} (±${Math.round(margin * 100)}%)`);
    await notify(tx, c.id, 'success', `Scan report: ${world!.name}`,
      `${job.actor} reports ${estimates.length} deposit(s), hazard rating ${world!.hazard}/5.\n${lines.join('\n')}\nEstimates are estimates. Legal asks us to stress this.`, at);
  } else if (job.type === 'build') {
    await tx.update(outposts).set({ status: 'active', lastExtractAt: at }).where(eq(outposts.id, p.outpostId));
    await finish(tx, job, {});
    await notify(tx, c.id, 'success', `${p.outpost} is operational`,
      `Construction crews report ${p.outpost} on ${p.deposit} is extracting. Ore accumulates in storage until you dispatch a hauler.`, at);
  } else if (job.type === 'haul') {
    await processHaul(tx, c, job);
  } else if (job.type === 'service') {
    await processService(tx, c, job);
  }
}

async function finish(tx: Tx, job: Job, result: unknown, status: 'done' | 'failed' = 'done') {
  await tx.update(jobs).set({ status, result }).where(eq(jobs.id, job.id));
}

async function bill(tx: Tx, c: Company, at: Date) {
  const costs = await dailyCosts(tx, c.id);
  await book(tx, c.id, -costs.wages, 'Wages', at);
  await book(tx, c.id, -costs.upkeep, 'Upkeep: ships and outposts', at);
  await book(tx, c.id, -costs.interest, 'Loan interest', at);
  const after = await getCompany(tx, c.id);
  const fin = await financials(tx, after);
  await tx
    .update(companies)
    .set({ lastBilledAt: at, rating: fin.rating, peakNetWorth: Math.max(after.peakNetWorth, fin.netWorth) })
    .where(eq(companies.id, c.id));
  if (fin.rating !== c.rating) {
    const better = fin.rating < c.rating;
    await notify(tx, c.id, better ? 'success' : 'warning', `Credit rating ${better ? 'upgraded' : 'downgraded'} to ${fin.rating}`,
      better
        ? `Congratulations! The Bureau of Fiscal Optimism has upgraded you to ${fin.rating}. Cheaper loans and a higher credit limit await.`
        : `The Bureau of Fiscal Optimism has downgraded you to ${fin.rating}. Your loan officer remains very polite about it.`, at);
  }
  await notify(tx, c.id, 'memo', 'Daily statement',
    `Wages ${fmtCr(costs.wages)}, upkeep ${fmtCr(costs.upkeep)}, interest ${fmtCr(costs.interest)}. Balance ${fmtCr(after.credits)}. Net worth ${fmtCr(fin.netWorth)}. Have a productive cycle!`, at);
  await scheduleDayEvents(tx, { ...c, lastBilledAt: at }, at);
}

/** Returns true if the company went bankrupt. */
async function checkSolvency(tx: Tx, companyId: number, at: Date): Promise<boolean> {
  const c = await getCompany(tx, companyId);
  if (c.status !== 'active') return true;
  const limit = RATINGS[c.rating].creditLimit;
  if (c.credits < -limit) {
    if (!c.insolventSince) {
      await tx.update(companies).set({ insolventSince: at }).where(eq(companies.id, companyId));
      await notify(tx, companyId, 'danger', 'OVERDRAFT NOTICE',
        `Your balance (${fmtCr(c.credits)}) is below your credit limit of ${fmtCr(-limit)}. Restore it within 24 game hours or the company will be liquidated. Our loan officers are rooting for you.`, at);
      return false;
    }
    const deadline = new Date(c.insolventSince.getTime() + gm(INSOLVENCY_GRACE_MINUTES));
    if (at >= deadline) {
      await bankrupt(tx, c, deadline, `Balance ${fmtCr(c.credits)} stayed below the credit limit for 24 hours.`);
      return true;
    }
  } else if (c.insolventSince) {
    await tx.update(companies).set({ insolventSince: null }).where(eq(companies.id, companyId));
    await notify(tx, companyId, 'success', 'Overdraft cleared', 'Your balance is back within your credit limit. The liquidators have been asked to stand down.', at);
  }
  return false;
}

async function bankrupt(tx: Tx, c: Company, at: Date, cause: string) {
  await closeCompany(tx, c, at, cause, 'bankrupt');
  await notify(tx, c.id, 'danger', 'COMPANY DISSOLVED',
    `${c.name} has been liquidated. Assets have been seized and sold at auction. Thank you for your service to the economy.`, at);
}

/** Close a company by choice. Its record goes to company history like a bankruptcy. */
export async function dissolveCompany(tx: Tx, c: Company, at: Date) {
  await closeCompany(tx, c, at, 'Voluntarily dissolved by its founder.', 'dissolved');
  await notify(tx, c.id, 'memo', 'Company dissolved',
    `${c.name} has been wound up at the founder's request. The Bureau of Fiscal Optimism wishes you luck with your next venture.`, at);
}

async function closeCompany(tx: Tx, c: Company, at: Date, cause: string, status: 'bankrupt' | 'dissolved') {
  const fin = await financials(tx, c);
  await tx.update(companies).set({ status, endedAt: at }).where(eq(companies.id, c.id));
  await tx.update(jobs).set({ status: 'failed', result: { error: 'company dissolved' } }).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running')));
  await tx.delete(haulQueue).where(eq(haulQueue.companyId, c.id));
  await tx.insert(companyHistory).values({
    userId: c.userId, companyName: c.name, foundedAt: c.foundedAt, endedAt: at,
    peakNetWorth: Math.max(c.peakNetWorth, fin.netWorth), cause,
  });
}

/** Found a company: generate its system, give it a ship, a probe and a loan. */
export async function foundCompany(tx: Tx, userId: number, requestedName: string | undefined, now: Date) {
  const seed = randomInt(1, 2 ** 31 - 1);
  const name = (requestedName?.trim() || generateCompanyName(seed)).slice(0, 40);
  const [c] = await tx
    .insert(companies)
    .values({ userId, name, seed, credits: 0, rating: START.rating, foundedAt: now, lastBilledAt: now, shipCounter: 0 })
    .returning();
  const company = c!;
  const gen = generateSystem(seed);
  const [sys] = await tx.insert(systems).values({ companyId: company.id, seed, name: gen.name }).returning();
  for (const w of gen.worlds) {
    const [wr] = await tx.insert(worlds).values({ systemId: sys!.id, name: w.name, type: w.type, distance: w.distance, hazard: w.hazard }).returning();
    await tx.insert(deposits).values(w.deposits.map((d) => ({ worldId: wr!.id, idx: d.idx, resource: d.resource, trueRichness: d.richness })));
  }
  for (const st of gen.stations) {
    const [sr] = await tx.insert(stations).values({ systemId: sys!.id, handle: st.handle, name: st.name, distance: st.distance }).returning();
    if (st.prices.length) await tx.insert(priceEntries).values(st.prices.map((p) => ({ stationId: sr!.id, ...p })));
  }
  await tx.insert(ships).values([
    { companyId: company.id, handle: 'ship-1', class: 'hauler', capacity: SHIP_CLASSES.hauler.capacity, location: 'station-alpha' },
    { companyId: company.id, handle: 'probe-1', class: 'probe', capacity: 0, location: 'station-alpha' },
  ]);
  await tx.update(companies).set({ shipCounter: 2 }).where(eq(companies.id, company.id));
  await book(tx, company.id, START.credits, 'Founding capital', now);
  await tx.insert(loans).values({ companyId: company.id, principal: START.loan, dailyRate: RATINGS[START.rating].dailyRate, takenAt: now });
  await book(tx, company.id, START.loan, 'Starting loan', now);
  await notify(tx, company.id, 'memo', `Welcome to ${gen.name}, ${name}!`,
    [
      `Congratulations on incorporating! Your charter grants you one hauler (ship-1), one survey probe (probe-1) and a ${fmtCr(START.loan)} starting loan. Interest starts now. No pressure.`,
      `Suggested first steps:`,
      `  1. survey send probe-1 <world>      scan a world (see the Survey panel)`,
      `  2. claim <world>/deposit-<n>       licence a promising deposit`,
      `  3. outpost build <world>/deposit-<n>`,
      `  4. haul ship-1 outpost-1 station-alpha     (queue haul ... to line up trips)`,
      `  5. market sell <commodity> all station-alpha`,
      `Type "help" any time. Mandatory fun is scheduled for Fridays.`,
    ].join('\n'), now);
  await scheduleDayEvents(tx, company, now);
  return getCompany(tx, company.id);
}

