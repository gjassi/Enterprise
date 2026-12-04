import { and, eq, gt, lte, sql } from 'drizzle-orm';
import { DURATIONS, MARKET, OUTPOST, Rng, hashSeed, COMMODITIES, type Commodity } from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import { deposits, outposts, priceEntries, priceEvents, sales, stations, systems, worlds } from '../db/schema.js';
import { GameError } from './errors.js';
import { DAY_MS, gm } from './time.js';
import type { Company } from './finance.js';
import { notify } from './messages.js';

export async function getSystem(tx: Tx, companyId: number) {
  const [s] = await tx.select().from(systems).where(eq(systems.companyId, companyId));
  if (!s) throw new Error(`system for company ${companyId} missing`);
  return s;
}

export async function findWorld(tx: Tx, companyId: number, name: string) {
  const sys = await getSystem(tx, companyId);
  const [w] = await tx.select().from(worlds).where(and(eq(worlds.systemId, sys.id), sql`upper(${worlds.name}) = upper(${name})`));
  if (!w) throw new GameError(`Unknown world "${name}". Try "survey list" or the Survey panel.`);
  return w;
}

export async function findStation(tx: Tx, companyId: number, handle: string) {
  const sys = await getSystem(tx, companyId);
  const [s] = await tx.select().from(stations).where(and(eq(stations.systemId, sys.id), eq(stations.handle, handle.toLowerCase())));
  if (!s) throw new GameError(`Unknown station "${handle}".`);
  return s;
}

/** "KEPLER-2A/deposit-3" -> deposit row (with its world). */
export async function findDeposit(tx: Tx, companyId: number, handle: string) {
  const m = /^(.+)\/deposit-(\d+)$/i.exec(handle);
  if (!m) throw new GameError(`Deposits look like WORLD/deposit-N, e.g. KEPLER-2A/deposit-1.`);
  const world = await findWorld(tx, companyId, m[1]!);
  const [d] = await tx.select().from(deposits).where(and(eq(deposits.worldId, world.id), eq(deposits.idx, Number(m[2]))));
  if (!d) throw new GameError(`${world.name} has no deposit-${m[2]}.`);
  return { deposit: d, world };
}

export const depositHandle = (worldName: string, idx: number) => `${worldName}/deposit-${idx}`;

export function legMinutes(fromAu: number, toAu: number) {
  return DURATIONS.legBase + DURATIONS.legPerAu * Math.abs(fromAu - toAu);
}

/** Distance from the star for any place a ship can be. */
export async function locationDistance(tx: Tx, companyId: number, location: string): Promise<number> {
  const sys = await getSystem(tx, companyId);
  const [st] = await tx.select().from(stations).where(and(eq(stations.systemId, sys.id), eq(stations.handle, location)));
  if (st) return st.distance;
  const [op] = await tx
    .select({ distance: worlds.distance })
    .from(outposts)
    .innerJoin(deposits, eq(outposts.depositId, deposits.id))
    .innerJoin(worlds, eq(deposits.worldId, worlds.id))
    .where(and(eq(outposts.companyId, companyId), eq(outposts.handle, location)));
  if (op) return op.distance;
  const [w] = await tx.select().from(worlds).where(and(eq(worlds.systemId, sys.id), eq(worlds.name, location)));
  if (w) return w.distance;
  return 1;
}

export function yieldPerCycle(richness: number, level: number) {
  return OUTPOST.baseYield * richness * level;
}

/** Lazily bring an outpost's storage up to time `at`. Exact, since only hauls remove ore. */
export async function settleOutpost(tx: Tx, outpostId: number, at: Date) {
  const [row] = await tx
    .select({ o: outposts, richness: deposits.trueRichness })
    .from(outposts)
    .innerJoin(deposits, eq(outposts.depositId, deposits.id))
    .where(eq(outposts.id, outpostId));
  if (!row) throw new Error(`outpost ${outpostId} missing`);
  const projected = projectStorage(row.o, row.richness, at);
  if (projected.lastExtractAt && projected.lastExtractAt !== row.o.lastExtractAt) {
    await tx.update(outposts).set({ storage: projected.storage, lastExtractAt: projected.lastExtractAt }).where(eq(outposts.id, outpostId));
  }
  return { ...row.o, ...projected, richness: row.richness };
}

export function projectStorage(o: typeof outposts.$inferSelect, richness: number, at: Date) {
  if (o.status !== 'active' || !o.lastExtractAt) return { storage: o.storage, lastExtractAt: o.lastExtractAt };
  const cycleMs = gm(OUTPOST.cycleMinutes);
  const cycles = Math.floor((at.getTime() - o.lastExtractAt.getTime()) / cycleMs);
  if (cycles <= 0) return { storage: o.storage, lastExtractAt: o.lastExtractAt };
  return {
    storage: Math.min(o.capacity, o.storage + cycles * yieldPerCycle(richness, o.level)),
    lastExtractAt: new Date(o.lastExtractAt.getTime() + cycles * cycleMs),
  };
}

export const dayIndex = (c: Company, at: Date) => Math.floor((at.getTime() - c.foundedAt.getTime()) / DAY_MS);

export async function currentPrice(tx: Tx, stationId: number, commodity: string, at: Date) {
  const [entry] = await tx.select().from(priceEntries).where(and(eq(priceEntries.stationId, stationId), eq(priceEntries.commodity, commodity)));
  if (!entry) return null;
  const events = await tx
    .select()
    .from(priceEvents)
    .where(and(eq(priceEvents.stationId, stationId), eq(priceEvents.commodity, commodity), lte(priceEvents.startAt, at), gt(priceEvents.endAt, at)));
  const multiplier = events.reduce((m, e) => m * e.multiplier, 1);
  return { entry, price: Math.round(entry.basePrice * multiplier), event: events[0]?.title ?? null };
}

export async function soldToday(tx: Tx, c: Company, stationId: number, commodity: string, at: Date) {
  const [row] = await tx
    .select()
    .from(sales)
    .where(and(eq(sales.companyId, c.id), eq(sales.stationId, stationId), eq(sales.commodity, commodity), eq(sales.dayIndex, dayIndex(c, at))));
  return row?.qty ?? 0;
}

/** Deterministically schedule price events for the game day starting at `dayStart`. */
export async function scheduleDayEvents(tx: Tx, c: Company, dayStart: Date) {
  const sys = await getSystem(tx, c.id);
  const stationRows = await tx.select().from(stations).where(eq(stations.systemId, sys.id));
  const day = dayIndex(c, dayStart);
  for (const st of stationRows) {
    const rng = new Rng(hashSeed(c.seed, 'events', day, st.handle));
    if (!rng.chance(MARKET.eventChance)) continue;
    const entries = await tx.select().from(priceEntries).where(eq(priceEntries.stationId, st.id));
    if (!entries.length) continue;
    const commodity = rng.pick(entries).commodity as Commodity;
    const shortage = rng.chance(0.6);
    const multiplier = shortage ? 1.4 : 0.7;
    const name = COMMODITIES[commodity].name;
    const title = shortage ? `${name} shortage +40%` : `${name} glut -30%`;
    const startAt = new Date(dayStart.getTime() + gm(rng.int(0, 17) * 60));
    const endAt = new Date(startAt.getTime() + gm(MARKET.eventHours * 60));
    await tx.insert(priceEvents).values({ stationId: st.id, commodity, multiplier, title, startAt, endAt });
    await notify(
      tx, c.id, 'info', `Market bulletin: ${st.name}`,
      `${title} expected at ${st.handle}, lasting ${MARKET.eventHours} hours. Plan your hauls accordingly. Or don't; we're a bulletin, not your manager.`,
      dayStart,
    );
  }
}
