import { and, asc, eq, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { BANDS, COMMODITIES, COSTS, DURATIONS, PARTS, band, effects, overall, partList, readParts, tripWear, type Commodity, type Parts } from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import { deposits, haulQueue, inventory, jobs, outposts, priceEntries, ships } from '../db/schema.js';
import { GameError } from './errors.js';
import { spend, type Company } from './finance.js';
import { notify } from './messages.js';
import { gm } from './time.js';
import { findStation, legMinutes, locationDistance, settleOutpost } from './world.js';

type Ship = typeof ships.$inferSelect;
type Job = typeof jobs.$inferSelect;

export const MAX_STOPS = 6;

export interface Route { stops: string[]; station: string }

export interface HaulParams {
  stops: { outpostId: number; outpost: string }[];
  stopIndex: number;
  stationId: number;
  station: string;
  phase: 'stop' | 'delivery';
  /** Leg-time multiplier from engines and navigation, fixed at launch. Absent on older trips (1). */
  time?: number;
  /** Usable share of the hold, fixed at launch. Absent on older trips (1). */
  capacity?: number;
  /** Distance flown, for wear at delivery. Absent on older trips (no wear). */
  au?: number;
}

/**
 * Parse "<ship> <outpost>[,<outpost>...] <station>" from command args.
 * Spaces around commas are tolerated: "outpost-1, outpost-2" works too.
 */
export function parseRoute(args: string[]): { ship: string; route: Route } {
  if (args.length < 3) throw new GameError('usage: haul <ship> <outpost>[,<outpost>...] <station>');
  const ship = args[0]!;
  const station = args[args.length - 1]!;
  const stops = args.slice(1, -1).join('').split(',').map((s) => s.trim()).filter(Boolean);
  if (!stops.length) throw new GameError('Name at least one outpost to load from.');
  if (stops.length > MAX_STOPS) throw new GameError(`A trip can have at most ${MAX_STOPS} stops.`);
  return { ship, route: { stops, station } };
}

export const routeText = (r: Route) => `${r.stops.join(' -> ')} -> ${r.station}`;

export async function findHauler(tx: Tx, companyId: number, handle: string): Promise<Ship> {
  const [ship] = await tx.select().from(ships).where(and(eq(ships.companyId, companyId), eq(ships.handle, handle)));
  if (!ship || ship.class !== 'hauler') throw new GameError(`"${handle}" is not one of your haulers.`);
  return ship;
}

/** Check a route is valid now: outposts exist and the station buys everything they produce. */
export async function validateRoute(tx: Tx, companyId: number, route: Route) {
  const st = await findStation(tx, companyId, route.station);
  const stops = [];
  for (const handle of route.stops) {
    const [row] = await tx
      .select({ o: outposts, resource: deposits.resource })
      .from(outposts)
      .innerJoin(deposits, eq(outposts.depositId, deposits.id))
      .where(and(eq(outposts.companyId, companyId), eq(outposts.handle, handle)));
    if (!row) throw new GameError(`Unknown outpost "${handle}".`);
    const [accepts] = await tx.select().from(priceEntries).where(and(eq(priceEntries.stationId, st.id), eq(priceEntries.commodity, row.resource)));
    if (!accepts) throw new GameError(`${st.handle} does not buy ${row.resource} (from ${handle}). Pick another station.`);
    stops.push(row.o);
  }
  return { station: st, stops };
}

/** Pay fuel and launch a trip for an idle hauler at time `at`. Returns a description. */
export interface Launch { cost: number; minutes: number }

export async function startHaul(tx: Tx, companyId: number, ship: Ship, route: Route, at: Date): Promise<Launch> {
  const { station, stops } = await validateRoute(tx, companyId, route);
  const fx = effects(readParts(ship.parts, ship.class));
  if (fx.grounded.length) {
    throw new GameError(`${ship.handle} is grounded: ${fx.grounded.map((id) => PARTS[id].name.toLowerCase()).join(' and ')} at 0%. Replace ${fx.grounded.length > 1 ? 'them' : 'it'} at a station ("replace ${ship.handle} ${fx.grounded[0]}").`);
  }
  const notReady = stops.find((o) => o.status !== 'active');
  if (notReady) throw new GameError(`${notReady.handle} is still under construction.`);

  // Distances along the route: ship -> stop1 -> ... -> stopN -> station.
  const points = [await locationDistance(tx, companyId, ship.location)];
  for (const o of stops) points.push(await locationDistance(tx, companyId, o.handle));
  points.push(station.distance);
  let totalAu = 0;
  for (let i = 1; i < points.length; i++) totalAu += Math.abs(points[i]! - points[i - 1]!);

  const firstLeg = (ship.location === stops[0]!.handle ? 0 : legMinutes(points[0]!, points[1]!) * fx.time) + DURATIONS.loadMinutes;
  let totalMinutes = firstLeg;
  for (let i = 2; i < points.length; i++) totalMinutes += legMinutes(points[i - 1]!, points[i]!) * fx.time + (i < points.length - 1 ? DURATIONS.loadMinutes : 0);

  const cost = Math.round((COSTS.haulBase + COSTS.haulPerAu * totalAu) * fx.fuel);
  await spend(tx, companyId, cost, `Fuel: ${ship.handle} ${routeText(route)}`, at);
  await tx.update(ships).set({ status: 'busy', location: 'in transit' }).where(eq(ships.id, ship.id));
  const params: HaulParams = {
    stops: stops.map((o) => ({ outpostId: o.id, outpost: o.handle })),
    stopIndex: 0,
    stationId: station.id,
    station: station.handle,
    phase: 'stop',
    time: fx.time,
    capacity: fx.capacity,
    au: Math.round(totalAu * 100) / 100,
  };
  await tx.insert(jobs).values({
    companyId, type: 'haul', actor: ship.handle, startAt: at, endAt: new Date(at.getTime() + gm(firstLeg)), cost,
    seed: randomInt(1, 2 ** 31 - 1), params: params as unknown as Record<string, unknown>,
  });
  return { cost, minutes: totalMinutes };
}

/** Accept params from before multi-stop hauls existed. */
function normalize(p: Record<string, any>): HaulParams {
  if (Array.isArray(p.stops)) return p as HaulParams;
  return {
    stops: [{ outpostId: p.outpostId, outpost: p.outpost }],
    stopIndex: 0,
    stationId: p.stationId,
    station: p.station,
    phase: p.phase === 'delivery' ? 'delivery' : 'stop',
  };
}

const cargoTotal = (cargo: Record<string, number>) => Object.values(cargo).reduce((a, b) => a + b, 0);
export const cargoText = (cargo: Record<string, number>) =>
  Object.entries(cargo).filter(([, q]) => q > 0).map(([c, q]) => `${q} ${c}`).join(', ') || 'nothing';

export async function processHaul(tx: Tx, c: Company, job: Job) {
  const at = job.endAt;
  const p = normalize(job.params as Record<string, any>);
  const [ship] = await tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, job.actor)));
  if (!ship) {
    await tx.update(jobs).set({ status: 'failed', result: { error: 'ship missing' } }).where(eq(jobs.id, job.id));
    return;
  }

  if (p.phase === 'stop') {
    const stop = p.stops[p.stopIndex]!;
    const o = await settleOutpost(tx, stop.outpostId, at);
    const [dep] = await tx.select().from(deposits).where(eq(deposits.id, o.depositId));
    const cargo = { ...ship.cargo };
    const usable = Math.floor(ship.capacity * (p.capacity ?? 1));
    const load = Math.max(0, Math.min(Math.floor(o.storage), usable - cargoTotal(cargo)));
    if (load > 0) {
      cargo[dep!.resource] = (cargo[dep!.resource] ?? 0) + load;
      await tx.update(outposts).set({ storage: o.storage - load }).where(eq(outposts.id, o.id));
      await tx.update(ships).set({ cargo }).where(eq(ships.id, ship.id));
    }
    const here = await locationDistance(tx, c.id, stop.outpost);
    const next = p.stopIndex + 1 < p.stops.length ? p.stops[p.stopIndex + 1]! : null;
    const nextParams: HaulParams = next ? { ...p, stopIndex: p.stopIndex + 1 } : { ...p, phase: 'delivery' };
    const minutes = next
      ? legMinutes(here, await locationDistance(tx, c.id, next.outpost)) * (p.time ?? 1) + DURATIONS.loadMinutes
      : legMinutes(here, await locationDistance(tx, c.id, p.station)) * (p.time ?? 1);
    await tx.update(jobs).set({ endAt: new Date(at.getTime() + gm(minutes)), params: nextParams as unknown as Record<string, unknown> }).where(eq(jobs.id, job.id));
    return;
  }

  // Delivery.
  const cargo = ship.cargo;
  for (const [commodity, qty] of Object.entries(cargo)) {
    if (qty <= 0) continue;
    await tx
      .insert(inventory)
      .values({ companyId: c.id, stationId: p.stationId, commodity, qty })
      .onConflictDoUpdate({ target: [inventory.companyId, inventory.stationId, inventory.commodity], set: { qty: sql`${inventory.qty} + ${qty}` } });
  }
  const before = readParts(ship.parts, ship.class);
  const parts = p.au === undefined ? before : tripWear(before, { au: p.au, units: cargoTotal(cargo), seed: job.seed });
  await tx.update(ships).set({ status: 'idle', location: p.station, cargo: {}, parts, condition: overall(parts) }).where(eq(ships.id, ship.id));
  await tx.update(jobs).set({ status: 'done', result: { delivered: cargo } }).where(eq(jobs.id, job.id));
  await warnWear(tx, c.id, ship.handle, before, parts, at);
  const route = p.stops.map((s) => s.outpost).join(', ');
  if (cargoTotal(cargo) > 0) {
    const names = Object.keys(cargo).map((k) => COMMODITIES[k as Commodity].name).join(' and ');
    await notify(tx, c.id, 'success', `Delivery: ${cargoText(cargo)} at ${p.station}`,
      `${ship.handle} delivered ${names} from ${route}. Cargo is in your hold at ${p.station}.`, at);
  } else {
    await notify(tx, c.id, 'warning', `${ship.handle} arrived empty`,
      `${route} had no ore ready. ${ship.handle} has completed a scenic tour of the system at company expense.`, at);
  }
  await startNextQueued(tx, c.id, ship.id, at);
}

/** One inbox warning when a part crosses into poor condition or fails. */
async function warnWear(tx: Tx, companyId: number, handle: string, before: Parts, after: Parts, at: Date) {
  const crossed = partList(after).filter((p) => band(p.c) !== band(before[p.id]?.c ?? 100) && (band(p.c) === 'poor' || band(p.c) === 'failed'));
  if (!crossed.length) return;
  const failed = crossed.filter((p) => p.c <= 0);
  const lines = crossed.map((p) => `  ${PARTS[p.id].name}: ${p.c}%. ${PARTS[p.id].effect}`);
  const grounded = failed.some((p) => PARTS[p.id].critical);
  await notify(tx, companyId, 'warning',
    grounded ? `${handle} is grounded` : `${handle}: ${crossed.map((p) => PARTS[p.id].name.toLowerCase()).join(', ')} below ${BANDS.worn}%`,
    `${lines.join('\n')}\nService it while docked: "ship ${handle}" shows costs; "repair ${handle} <part>", "restore ..." or "replace ...".`, at);
}

/**
 * If the ship is idle, start the first queued trip that can run. A trip that
 * cannot start (no funds, outpost not ready) is dropped with a notice so the
 * queue never stalls.
 */
export async function startNextQueued(tx: Tx, companyId: number, shipId: number, at: Date): Promise<{ launch: Launch; route: Route } | null> {
  for (;;) {
    const [ship] = await tx.select().from(ships).where(eq(ships.id, shipId));
    if (!ship || ship.status !== 'idle') return null;
    const [next] = await tx.select().from(haulQueue).where(eq(haulQueue.shipId, shipId)).orderBy(asc(haulQueue.id)).limit(1);
    if (!next) return null;
    await tx.delete(haulQueue).where(eq(haulQueue.id, next.id));
    const route = { stops: next.stops, station: next.station };
    try {
      const launch = await tx.transaction((sp) => startHaul(sp, companyId, ship, route, at));
      return { launch, route };
    } catch (err) {
      if (!(err instanceof GameError)) throw err;
      await notify(tx, companyId, 'warning', `${ship.handle}: queued trip skipped`,
        `Could not start ${routeText(route)}: ${err.message} Moving on to the next trip in the queue.`, at);
    }
  }
}

export async function queuedTrips(tx: Tx, shipId: number) {
  return tx.select().from(haulQueue).where(eq(haulQueue.shipId, shipId)).orderBy(asc(haulQueue.id));
}
