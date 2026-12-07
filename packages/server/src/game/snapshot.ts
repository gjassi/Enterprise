import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { OUTPOST, PARTS, RATINGS, SHIP_CLASSES, partList, readParts, INSOLVENCY_GRACE_MINUTES, type Commodity, type CompanyView, type GameState } from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import {
  companyHistory, deposits, inventory, jobs, ledger, loans, messages, outposts, priceEntries,
  ships, stations, surveyReports, userVars, users, worlds,
} from '../db/schema.js';
import { dailyCosts, financials, type Company } from './finance.js';
import type { HaulParams } from './hauls.js';
import type { ServiceParams } from './service.js';
import { devToolsEnabled } from './dev.js';
import { dayMs, getScale, gm } from './time.js';
import { currentPrice, depositHandle, getSystem, projectStorage, soldToday, yieldPerCycle } from './world.js';

export async function buildState(tx: Tx, userId: number, company: Company | null, now: Date): Promise<GameState> {
  const [user] = await tx.select().from(users).where(eq(users.id, userId));
  const history = await tx.select().from(companyHistory).where(eq(companyHistory.userId, userId)).orderBy(desc(companyHistory.endedAt));
  return {
    serverNow: now.getTime(),
    timeScale: getScale(),
    user: { email: user!.email },
    company: company ? await companyView(tx, company, now) : null,
    vars: (await tx.select().from(userVars).where(eq(userVars.userId, userId)).orderBy(asc(userVars.createdAt))).map((v) => ({ name: v.name, value: v.value })),
    devTools: devToolsEnabled(),
    history: history.map((h) => ({
      companyName: h.companyName, foundedAt: h.foundedAt.getTime(), endedAt: h.endedAt.getTime(), peakNetWorth: h.peakNetWorth, cause: h.cause,
    })),
  };
}

async function companyView(tx: Tx, c: Company, now: Date): Promise<CompanyView> {
  const sys = await getSystem(tx, c.id);
  const fin = await financials(tx, c);

  const worldRows = await tx.select().from(worlds).where(eq(worlds.systemId, sys.id)).orderBy(asc(worlds.distance));
  const reports = await tx.select().from(surveyReports).where(eq(surveyReports.companyId, c.id)).orderBy(asc(surveyReports.createdAt));
  const latest = new Map(reports.map((r) => [r.worldId, r]));
  const outpostRows = await tx
    .select({ o: outposts, depositId: deposits.id, idx: deposits.idx, resource: deposits.resource, richness: deposits.trueRichness, world: worlds.name })
    .from(outposts)
    .innerJoin(deposits, eq(outposts.depositId, deposits.id))
    .innerJoin(worlds, eq(deposits.worldId, worlds.id))
    .where(eq(outposts.companyId, c.id))
    .orderBy(asc(outposts.id));
  const outpostByDeposit = new Map(outpostRows.map((r) => [r.depositId, r.o.handle]));

  const worldViews = [];
  for (const w of worldRows) {
    const report = latest.get(w.id);
    const deps = report ? await tx.select().from(deposits).where(eq(deposits.worldId, w.id)).orderBy(asc(deposits.idx)) : [];
    worldViews.push({
      name: w.name,
      type: w.type as CompanyView['worlds'][number]['type'],
      distance: w.distance,
      hazard: report ? w.hazard : null,
      surveyed: !!report,
      deposits: deps.map((d) => {
        const est = report!.estimates.find((e) => e.depositId === d.id);
        return {
          handle: depositHandle(w.name, d.idx),
          idx: d.idx,
          resource: d.resource as Commodity,
          estimate: est?.estimate ?? null,
          margin: report!.margin,
          claimed: d.claimedBy === c.id,
          outpost: outpostByDeposit.get(d.id) ?? null,
        };
      }),
    });
  }

  const stationRows = await tx.select().from(stations).where(eq(stations.systemId, sys.id)).orderBy(asc(stations.id));
  const stationViews = [];
  for (const st of stationRows) {
    const entries = await tx.select().from(priceEntries).where(eq(priceEntries.stationId, st.id)).orderBy(asc(priceEntries.commodity));
    const prices = [];
    for (const e of entries) {
      const p = await currentPrice(tx, st.id, e.commodity, now);
      prices.push({
        commodity: e.commodity as Commodity, price: p!.price, basePrice: e.basePrice,
        capRemaining: e.dailyCap - (await soldToday(tx, c, st.id, e.commodity, now)), event: p!.event,
      });
    }
    const inv = await tx.select().from(inventory).where(and(eq(inventory.companyId, c.id), eq(inventory.stationId, st.id), sql`${inventory.qty} > 0`));
    stationViews.push({
      handle: st.handle, name: st.name, distance: st.distance, prices,
      inventory: inv.map((i) => ({ commodity: i.commodity as Commodity, qty: i.qty })),
    });
  }

  const cyclesPerDay = dayMs() / gm(OUTPOST.cycleMinutes);
  const shipRows = await tx.select().from(ships).where(eq(ships.companyId, c.id)).orderBy(asc(ships.id));
  const jobRows = await tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running'))).orderBy(asc(jobs.endAt));
  const loanRows = await tx.select().from(loans).where(and(eq(loans.companyId, c.id), eq(loans.status, 'open')));
  const ledgerRows = await tx.select().from(ledger).where(eq(ledger.companyId, c.id)).orderBy(desc(ledger.id)).limit(40);
  const messageRows = await tx.select().from(messages).where(eq(messages.companyId, c.id)).orderBy(desc(messages.id)).limit(60);

  return {
    id: c.id,
    name: c.name,
    credits: c.credits,
    debt: fin.debt,
    rating: c.rating,
    creditLimit: RATINGS[c.rating].creditLimit,
    netWorth: fin.netWorth,
    foundedAt: c.foundedAt.getTime(),
    insolventSince: c.insolventSince?.getTime() ?? null,
    insolvencyDeadline: c.insolventSince ? c.insolventSince.getTime() + gm(INSOLVENCY_GRACE_MINUTES) : null,
    systemName: sys.name,
    worlds: worldViews,
    stations: stationViews,
    outposts: outpostRows.map(({ o, idx, resource, richness, world }) => ({
      handle: o.handle,
      deposit: depositHandle(world, idx),
      resource: resource as Commodity,
      status: o.status,
      storage: Math.floor(projectStorage(o, richness, now).storage),
      capacity: o.capacity,
      // Players see the yield their survey promised, not the hidden truth... until it is running.
      yieldPerDay: o.status === 'active' ? Math.round(yieldPerCycle(richness, o.level) * cyclesPerDay) : 0,
      condition: o.condition,
    })),
    ships: shipRows.map((s) => ({
      handle: s.handle, class: s.class, className: SHIP_CLASSES[s.class].name, capacity: s.capacity, condition: s.condition,
      status: s.status, location: s.location,
      cargo: Object.entries(s.cargo).filter(([, q]) => q > 0).map(([commodity, qty]) => ({ commodity: commodity as Commodity, qty })),
      parts: partList(readParts(s.parts, s.class)),
    })),
    jobs: jobRows.map((j) => ({ id: j.id, type: j.type, actor: j.actor, summary: jobSummary(j), startAt: j.startAt.getTime(), endAt: j.endAt.getTime() })),
    loans: loanRows.map((l) => ({ id: l.id, principal: l.principal, dailyRate: l.dailyRate })),
    ledger: ledgerRows.map((l) => ({ amount: l.amount, reason: l.reason, at: l.at.getTime() })),
    messages: messageRows.map((m) => ({ id: m.id, kind: m.kind, subject: m.subject, body: m.body, read: m.read, at: m.at.getTime() })),
    dailyCosts: await dailyCosts(tx, c.id),
    nextBillingAt: c.lastBilledAt.getTime() + dayMs(),
  };
}

function jobSummary(j: typeof jobs.$inferSelect): string {
  const p = j.params as Record<string, any>;
  if (j.type === 'survey') return `Scanning ${p.world}`;
  if (j.type === 'build') return `Building ${p.outpost} on ${p.deposit}`;
  if (j.type === 'haul') {
    const h = j.params as unknown as HaulParams;
    if (!Array.isArray(h.stops)) return `Hauling to ${p.station}`;
    const stops = h.stops.map((x) => x.outpost).join(',');
    return h.phase === 'delivery' ? `Delivering to ${h.station} (from ${stops})` : `To ${h.stops[h.stopIndex]!.outpost} (stop ${h.stopIndex + 1}/${h.stops.length}), then ${h.station}`;
  }
  if (j.type === 'service') {
    const s = j.params as unknown as ServiceParams;
    return `In the yard at ${s.station}: ${s.action} ${s.parts.map((x) => PARTS[x.part].name.toLowerCase()).join(', ')}`;
  }
  return j.type;
}
