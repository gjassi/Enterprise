import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import {
  COMMANDS, COMMODITIES, COSTS, DURATIONS, MAX_REPEAT, PARTS, RATINGS, SERVICE_ACTIONS, SHIP_CLASSES, band, effects, impact, overall, partList, quote, readParts, checkVarName, expandVars, isReadOnly, renameInValue, tokenize,
  type Commodity, type CommandResult, type ServiceAction, type ShipClass,
} from '@enterprise/shared';
import { db, type Tx } from '../db/client.js';
import {
  companies, companyHistory, deposits, haulQueue, inventory, jobs, ledger, loans, messages, outposts,
  sales, ships, stations, surveyReports, userVars, worlds,
} from '../db/schema.js';
import { devToolsEnabled, setTimeScale } from '../game/dev.js';
import { activeCompany, dissolveCompany, foundCompany, lockCompany, lockUser, resolveCompany } from '../game/engine.js';
import { GameError } from '../game/errors.js';
import { startService } from '../game/service.js';
import { cargoText, findHauler, parseRoute, queuedTrips, routeText, startHaul, startNextQueued, validateRoute, type HaulParams, type Launch, type Route } from '../game/hauls.js';
import { book, dailyCosts, financials, getCompany, openDebt, spend, type Company } from '../game/finance.js';
import { dayMs, fmtCr, fmtGameDuration, gm, getScale, syncScale } from '../game/time.js';
import {
  currentPrice, dayIndex, depositHandle, findDeposit, findStation, findWorld, getSystem,
  legMinutes, locationDistance, projectStorage, soldToday,
} from '../game/world.js';

interface Ctx {
  /** The line as typed, before saved names were expanded. */
  raw: string;
  tx: Tx;
  userId: number;
  company: Company | null;
  now: Date;
  out: string[];
  /** Repeat count from a leading number, as in "3 queue haul ...". 1 when absent. */
  count: number;
  /** Set by a command that asks the operator a y/n question. */
  prompt?: CommandResult['prompt'];
}
type Handler = (ctx: Ctx, args: string[]) => Promise<void>;

function need(ctx: Ctx): Company {
  if (!ctx.company) throw new GameError('You have no active company. Type "company found [name]" to start one.');
  return ctx.company;
}

const eta = (realMs: number) => `${fmtGameDuration(realMs)} game time${getScale() !== 1 ? ` (~${Math.max(1, Math.round(realMs / 1000))}s real)` : ''}`;
const dispatched = (ship: string, route: Route, l: Launch) =>
  `${ship} dispatched: ${routeText(route)}. Fuel ${fmtCr(l.cost)}. Delivery in ~${eta(gm(l.minutes))}.`;
/** Queue the trip ctx.count times. A free ship with an empty queue starts the first one now. */
async function queueTrips(ctx: Ctx, c: Company, ship: Awaited<ReturnType<typeof findHauler>>, route: Route) {
  await validateRoute(ctx.tx, c.id, route);
  const queued = await queuedTrips(ctx.tx, ship.id);
  let toQueue = ctx.count;
  if (ship.status === 'idle' && !queued.length) {
    const launch = await startHaul(ctx.tx, c.id, ship, route, ctx.now);
    ctx.out.push(`${ship.handle} was free, so the ${ctx.count > 1 ? 'first ' : ''}trip starts now.`, dispatched(ship.handle, route, launch));
    if (!--toQueue) return;
  }
  const row = { companyId: c.id, shipId: ship.id, stops: route.stops, station: route.station, createdAt: ctx.now };
  await ctx.tx.insert(haulQueue).values(Array.from({ length: toQueue }, () => row));
  // Defensive: an idle ship with a backlog should never sit still.
  if (ship.status === 'idle' && toQueue === ctx.count) await startNextQueued(ctx.tx, c.id, ship.id, ctx.now);
  const first = queued.length + 1;
  ctx.out.push(toQueue === 1
    ? `Queued for ${ship.handle} at position ${first}: ${routeText(route)}. Fuel is paid when the trip starts.`
    : `Queued ${toQueue} trips for ${ship.handle} at positions ${first}-${first + toQueue - 1}: ${routeText(route)}. Fuel is paid as each trip starts.`);
}

const table = (rows: string[][]) => {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? '').length)));
  return rows.map((r) => r.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd());
};

const handlers: Record<string, Handler> = {
  async help(ctx, [cmd]) {
    if (cmd) {
      const spec = COMMANDS.find((c) => c.name === cmd);
      if (!spec) throw new GameError(`No such command "${cmd}".`);
      ctx.out.push(`usage: ${spec.usage}`, spec.summary);
      return;
    }
    ctx.out.push('Available commands:', ...table(COMMANDS.map((c) => [`  ${c.usage}`, c.summary])));
    ctx.out.push(
      'Client: clear, open <panel>, run <app>, pin <command>, unpin <page>, exit [confirm].',
      'Keys: Up/Down history, Tab completes, Alt+1..7 panels, Esc or Ctrl+K (Cmd+K) focuses the prompt.',
    );
  },

  async ping(ctx) {
    ctx.out.push('pong. The command layer thanks you for your continued engagement.');
  },

  async status(ctx) {
    const c = need(ctx);
    const fin = await financials(ctx.tx, c);
    const running = await ctx.tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running')));
    ctx.out.push(
      `${c.name}`,
      `  Credits     ${fmtCr(c.credits)}`,
      `  Debt        ${fmtCr(fin.debt)}`,
      `  Net worth   ${fmtCr(fin.netWorth)}`,
      `  Rating      ${c.rating}  (credit limit ${fmtCr(RATINGS[c.rating].creditLimit)})`,
      `  Jobs        ${running.length} running`,
    );
    if (c.insolventSince) ctx.out.push(`  !! OVERDRAWN since ${c.insolventSince.toISOString()}. Restore balance or face liquidation.`);
  },

  async company(ctx, [sub, ...rest]) {
    if (sub === 'dissolve') {
      const c = need(ctx);
      if (rest[0] !== 'confirm') {
        const fin = await financials(ctx.tx, c);
        const running = await ctx.tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running')));
        ctx.out.push(
          `!! This permanently closes ${c.name}. It cannot be undone.`,
          `   Credits ${fmtCr(c.credits)}, debt ${fmtCr(fin.debt)}, net worth ${fmtCr(fin.netWorth)}, ${running.length} running job(s).`,
          '   Ships, outposts, cargo, claims, queues and the star system are all lost. The company goes into your history.',
          '   Your saved names (vars) are kept. You can found a new company straight away.',
          '   To proceed: company dissolve confirm',
        );
        return;
      }
      await dissolveCompany(ctx.tx, c, ctx.now);
      ctx.company = null;
      ctx.out.push(`${c.name} has been dissolved. Found a new one with "company found [name]".`);
      return;
    }
    if (sub !== 'found') throw new GameError('usage: company found [name] | company dissolve [confirm]');
    if (ctx.company) throw new GameError(`You already run ${ctx.company.name}. One company at a time, per Regulation 7(b).`);
    const c = await foundCompany(ctx.tx, ctx.userId, rest.join(' '), ctx.now);
    ctx.company = c;
    ctx.out.push(`${c.name} is incorporated. Check your messages for your welcome memo.`);
  },

  async survey(ctx, [sub, probeHandle, worldName]) {
    const c = need(ctx);
    if (!sub || sub === 'list') {
      const reports = await ctx.tx
        .select({ r: surveyReports, world: worlds.name, hazard: worlds.hazard })
        .from(surveyReports)
        .innerJoin(worlds, eq(surveyReports.worldId, worlds.id))
        .where(eq(surveyReports.companyId, c.id))
        .orderBy(desc(surveyReports.createdAt));
      if (!reports.length) return void ctx.out.push('No scan reports yet. usage: survey send <probe> <world>');
      for (const { r, world, hazard } of reports) {
        ctx.out.push(`${world} (hazard ${hazard}/5, ±${Math.round(r.margin * 100)}%)`);
        for (const e of r.estimates) ctx.out.push(`  ${depositHandle(world, e.idx)}  ${e.resource.padEnd(9)} ~${e.estimate.toFixed(2)}`);
      }
      return;
    }
    if (sub !== 'send' || !probeHandle || !worldName) throw new GameError('usage: survey send <probe> <world>');
    const [probe] = await ctx.tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, probeHandle)));
    if (!probe || probe.class !== 'probe') throw new GameError(`"${probeHandle}" is not one of your probes.`);
    if (probe.status !== 'idle') throw new GameError(`${probe.handle} is busy.`);
    const world = await findWorld(ctx.tx, c.id, worldName);
    const cost = Math.round(COSTS.surveyBase + COSTS.surveyPerAu * world.distance);
    await spend(ctx.tx, c.id, cost, `Survey of ${world.name}`, ctx.now);
    const minutes = Math.min(DURATIONS.surveyMax, DURATIONS.surveyMin + world.distance * 4.5);
    const endAt = new Date(ctx.now.getTime() + gm(minutes));
    await ctx.tx.update(ships).set({ status: 'busy', location: world.name }).where(eq(ships.id, probe.id));
    await ctx.tx.insert(jobs).values({
      companyId: c.id, type: 'survey', actor: probe.handle, startAt: ctx.now, endAt, cost, seed: randomInt(1, 2 ** 31 - 1),
      params: { worldId: world.id, world: world.name, margin: SHIP_CLASSES.probe.margin },
    });
    ctx.out.push(`${probe.handle} launched to ${world.name} for ${fmtCr(cost)}. Scan report in ${eta(endAt.getTime() - ctx.now.getTime())}.`);
  },

  async claim(ctx, [handle]) {
    const c = need(ctx);
    if (!handle) throw new GameError('usage: claim <world>/deposit-<n>');
    const { deposit, world } = await findDeposit(ctx.tx, c.id, handle);
    const [report] = await ctx.tx.select().from(surveyReports).where(and(eq(surveyReports.companyId, c.id), eq(surveyReports.worldId, world.id))).limit(1);
    if (!report) throw new GameError(`The Licensing Department requires a scan report of ${world.name} before you can claim it.`);
    if (deposit.claimedBy) throw new GameError(`${depositHandle(world.name, deposit.idx)} is already claimed.`);
    await spend(ctx.tx, c.id, COSTS.claimFee, `Claim licence ${depositHandle(world.name, deposit.idx)}`, ctx.now);
    await ctx.tx.update(deposits).set({ claimedBy: c.id }).where(eq(deposits.id, deposit.id));
    ctx.out.push(`Claim registered: ${depositHandle(world.name, deposit.idx)} (${fmtCr(COSTS.claimFee)}). Next: outpost build ${depositHandle(world.name, deposit.idx)}`);
  },

  async outpost(ctx, [sub, handle]) {
    const c = need(ctx);
    if (!sub || sub === 'list') {
      const rows = await outpostRows(ctx.tx, c.id);
      if (!rows.length) return void ctx.out.push('No outposts. usage: outpost build <world>/deposit-<n>');
      ctx.out.push(...table([
        ['OUTPOST', 'DEPOSIT', 'RESOURCE', 'STATUS', 'STORAGE'],
        ...rows.map(({ o, world, idx, resource, richness }) => [
          o.handle, depositHandle(world, idx), resource, o.status,
          `${Math.floor(projectStorage(o, richness, ctx.now).storage)}/${o.capacity}`,
        ]),
      ]));
      return;
    }
    if (sub !== 'build' || !handle) throw new GameError('usage: outpost build <world>/deposit-<n>');
    const { deposit, world } = await findDeposit(ctx.tx, c.id, handle);
    if (deposit.claimedBy !== c.id) throw new GameError(`You must claim ${depositHandle(world.name, deposit.idx)} first.`);
    const [existing] = await ctx.tx.select().from(outposts).where(eq(outposts.depositId, deposit.id));
    if (existing) throw new GameError(`${existing.handle} already occupies that deposit.`);
    await spend(ctx.tx, c.id, COSTS.outpostBuild, `Outpost construction on ${depositHandle(world.name, deposit.idx)}`, ctx.now);
    const fresh = await getCompany(ctx.tx, c.id);
    const n = fresh.outpostCounter + 1;
    await ctx.tx.update(companies).set({ outpostCounter: n }).where(eq(companies.id, c.id));
    const [o] = await ctx.tx.insert(outposts).values({
      companyId: c.id, depositId: deposit.id, handle: `outpost-${n}`, status: 'building', capacity: 600,
    }).returning();
    const minutes = DURATIONS.buildMin + ((world.hazard - 1) / 4) * (DURATIONS.buildMax - DURATIONS.buildMin);
    const endAt = new Date(ctx.now.getTime() + gm(minutes));
    await ctx.tx.insert(jobs).values({
      companyId: c.id, type: 'build', actor: o!.handle, startAt: ctx.now, endAt, cost: COSTS.outpostBuild, seed: randomInt(1, 2 ** 31 - 1),
      params: { outpostId: o!.id, outpost: o!.handle, deposit: depositHandle(world.name, deposit.idx) },
    });
    ctx.out.push(`Construction of ${o!.handle} begun on ${depositHandle(world.name, deposit.idx)}. Operational in ${eta(endAt.getTime() - ctx.now.getTime())}.`);
  },

  async haul(ctx, args) {
    const c = need(ctx);
    const { ship: handle, route } = parseRoute(args);
    const ship = await findHauler(ctx.tx, c.id, handle);
    if (ship.status !== 'idle') {
      // Check the route now, so the operator is never asked about a trip that can't run.
      await validateRoute(ctx.tx, c.id, route);
      const queued = (await queuedTrips(ctx.tx, ship.id)).length;
      const n = ctx.count;
      ctx.out.push(`${ship.handle} is busy${queued ? ` with ${queued} trip(s) already queued` : ''}.`);
      ctx.prompt = {
        question: `Queue ${n > 1 ? `${n} trips` : 'this trip'} for ${ship.handle} (${routeText(route)})? (y/n)`,
        yes: `${n > 1 ? `${n} ` : ''}queue haul ${args.join(' ')}`,
      };
      return;
    }
    if (ctx.count > 1) return queueTrips(ctx, c, ship, route);
    const launch = await startHaul(ctx.tx, c.id, ship, route, ctx.now);
    ctx.out.push(dispatched(ship.handle, route, launch));
  },

  async queue(ctx, [sub, ...args]) {
    const c = need(ctx);
    if (sub === 'haul') {
      const { ship: handle, route } = parseRoute(args);
      return queueTrips(ctx, c, await findHauler(ctx.tx, c.id, handle), route);
    }
    if (sub === 'remove' || sub === 'rm' || sub === 'clear') {
      const [handle, nStr] = args;
      if (!handle) throw new GameError(`usage: queue ${sub === 'clear' ? 'clear <ship>' : 'remove <ship> <n>'}`);
      const ship = await findHauler(ctx.tx, c.id, handle);
      const queued = await queuedTrips(ctx.tx, ship.id);
      if (sub === 'clear') {
        await ctx.tx.delete(haulQueue).where(eq(haulQueue.shipId, ship.id));
        return void ctx.out.push(`Cleared ${queued.length} queued trip(s) for ${ship.handle}. The current trip, if any, continues.`);
      }
      const n = Number(nStr);
      const item = Number.isInteger(n) ? queued[n - 1] : undefined;
      if (!item) throw new GameError(queued.length ? `${ship.handle} has trips 1-${queued.length} queued.` : `${ship.handle} has nothing queued.`);
      await ctx.tx.delete(haulQueue).where(eq(haulQueue.id, item.id));
      ctx.out.push(`Removed #${n} from ${ship.handle}'s queue: ${routeText(item)}.`);
      return;
    }
    if (sub && sub !== 'list') {
      // "queue ship-1": one ship's queue in detail.
      const ship = await findHauler(ctx.tx, c.id, sub);
      const [job] = await ctx.tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.actor, ship.handle), eq(jobs.status, 'running')));
      const queued = await queuedTrips(ctx.tx, ship.id);
      ctx.out.push(`${ship.handle}  ${SHIP_CLASSES.hauler.name}, ${ship.capacity} units  cargo: ${cargoText(ship.cargo)}`);
      if (job) {
        const p = job.params as unknown as HaulParams;
        const where = p.phase === 'delivery' ? `delivering to ${p.station}` : `heading to ${p.stops[p.stopIndex]!.outpost} (stop ${p.stopIndex + 1}/${p.stops.length})`;
        ctx.out.push(`  now  ${p.stops.map((s) => s.outpost).join(' -> ')} -> ${p.station}   ${where}, next arrival ${eta(job.endAt.getTime() - ctx.now.getTime())}`);
      } else {
        ctx.out.push(`  now  idle at ${ship.location}`);
      }
      if (!queued.length) ctx.out.push('  (queue empty)');
      queued.forEach((q, i) => ctx.out.push(`  ${String(i + 1).padStart(3)}  ${routeText(q)}`));
      if (queued.length) ctx.out.push(`Remove with "queue remove ${ship.handle} <n>".`);
      return;
    }
    // "queue": overview of every hauler.
    const haulers = await ctx.tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.class, 'hauler'))).orderBy(asc(ships.id));
    const rows: string[][] = [['SHIP', 'STATUS', 'CURRENT TRIP', 'QUEUED', 'NEXT UP']];
    for (const s of haulers) {
      const [job] = await ctx.tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.actor, s.handle), eq(jobs.status, 'running')));
      const queued = await queuedTrips(ctx.tx, s.id);
      const p = job?.params as unknown as HaulParams | undefined;
      rows.push([
        s.handle, s.status,
        p?.stops ? `${p.stops.map((x) => x.outpost).join(',')} -> ${p.station}` : '-',
        String(queued.length),
        queued[0] ? routeText(queued[0]) : '-',
      ]);
    }
    ctx.out.push(...table(rows), 'Details: queue <ship>');
  },

  async fleet(ctx, [sub, cls]) {
    const c = need(ctx);
    if (sub === 'buy') {
      if (cls !== 'hauler' && cls !== 'probe') throw new GameError('usage: fleet buy <hauler|probe>');
      const spec = SHIP_CLASSES[cls as ShipClass];
      await spend(ctx.tx, c.id, spec.price, `Purchase: ${spec.name}`, ctx.now);
      const count = (await ctx.tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.class, cls)))).length;
      const handle = `${cls === 'probe' ? 'probe' : 'ship'}-${count + 1}`;
      await ctx.tx.insert(ships).values({ companyId: c.id, handle, class: cls, capacity: spec.capacity, location: 'station-alpha' });
      ctx.out.push(`${spec.name} delivered to station-alpha as ${handle} for ${fmtCr(spec.price)}.`);
      return;
    }
    const rows = await ctx.tx.select().from(ships).where(eq(ships.companyId, c.id)).orderBy(asc(ships.id));
    ctx.out.push(...table([
      ['SHIP', 'CLASS', 'STATUS', 'LOCATION', 'CARGO', 'COND.'],
      ...rows.map((s) => [s.handle, s.class, s.status, s.location, Object.keys(s.cargo).length ? cargoText(s.cargo) : '-', `${s.condition}%`]),
    ]), 'Parts and service prices: ship <ship>');
  },

  /** One ship's parts, their effects now, and what each kind of service would cost. */
  async ship(ctx, [handle]) {
    const c = need(ctx);
    if (!handle) throw new GameError('usage: ship <ship>');
    const [s] = await ctx.tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, handle)));
    if (!s) throw new GameError(`"${handle}" is not one of your ships.`);
    const parts = readParts(s.parts, s.class);
    const list = partList(parts);
    const cond = overall(parts);
    ctx.out.push(`${s.handle}  ${SHIP_CLASSES[s.class].name}  ${s.status} at ${s.location}  overall ${cond}% (${band(cond)})`);
    if (!list.length) return void ctx.out.push('No serviceable parts on this class yet.');
    const price = (a: ServiceAction, id: (typeof list)[number]['id']) => {
      const q = quote(a, id, parts[id]!);
      return 'refused' in q ? '-' : `${fmtCr(q.cost)} ${fmtGameDuration(gm(q.minutes))}`;
    };
    ctx.out.push(...table([
      ['PART', 'COND', 'MAX', 'NOW', ...SERVICE_ACTIONS.map((a) => a.toUpperCase())],
      ...list.map((p) => [PARTS[p.id].name, `${p.c}%`, `${p.max}%`, impact(p.id, p.c) ?? '-', ...SERVICE_ACTIONS.map((a) => price(a, p.id))]),
    ]));
    const fx = effects(parts);
    ctx.out.push(`Legs x${fx.time}  fuel x${fx.fuel}  usable hold ${Math.floor(s.capacity * fx.capacity)}/${s.capacity}${fx.grounded.length ? '  GROUNDED' : ''}`);
    ctx.out.push(`Service while docked and idle: repair|restore ${s.handle} <part|all>, replace ${s.handle} <part>. Parts: ${list.map((p) => p.id).join(', ')}.`);
  },

  repair: (ctx, args) => service(ctx, 'repair', args),
  restore: (ctx, args) => service(ctx, 'restore', args),
  replace: (ctx, args) => service(ctx, 'replace', args),

  async market(ctx, args) {
    const c = need(ctx);
    if (args[0] === 'sell') return sell(ctx, c, args.slice(1));
    const sys = await getSystem(ctx.tx, c.id);
    const list = await ctx.tx.select().from(stations).where(eq(stations.systemId, sys.id)).orderBy(asc(stations.id));
    for (const st of list.filter((s) => !args[0] || s.handle === args[0])) {
      ctx.out.push(`${st.handle}  ${st.name}  (${st.distance} AU)`);
      const entries = await ctx.tx.execute<{ commodity: string }>(sql`select commodity from price_entries where station_id = ${st.id} order by commodity`);
      const rows: string[][] = [['  COMMODITY', 'PRICE', 'CAP LEFT', 'HELD', 'EVENT']];
      for (const { commodity } of entries.rows) {
        const p = await currentPrice(ctx.tx, st.id, commodity, ctx.now);
        const [held] = await ctx.tx.select().from(inventory).where(and(eq(inventory.companyId, c.id), eq(inventory.stationId, st.id), eq(inventory.commodity, commodity)));
        const capLeft = p!.entry.dailyCap - (await soldToday(ctx.tx, c, st.id, commodity, ctx.now));
        rows.push([`  ${commodity}`, fmtCr(p!.price), String(capLeft), String(held?.qty ?? 0), p!.event ?? '']);
      }
      ctx.out.push(...table(rows));
    }
  },

  async finance(ctx, [sub, amountStr]) {
    const c = need(ctx);
    const amount = Math.floor(Number(amountStr));
    if (sub === 'loan') {
      if (!(amount > 0)) throw new GameError('usage: finance loan <amount>');
      const debt = await openDebt(ctx.tx, c.id);
      const r = RATINGS[c.rating];
      if (debt + amount > r.maxDebt) throw new GameError(`At rating ${c.rating} your lenders cap total debt at ${fmtCr(r.maxDebt)}. You owe ${fmtCr(debt)}.`);
      await ctx.tx.insert(loans).values({ companyId: c.id, principal: amount, dailyRate: r.dailyRate, takenAt: ctx.now });
      await book(ctx.tx, c.id, amount, 'Loan drawn', ctx.now);
      ctx.out.push(`Loan of ${fmtCr(amount)} approved at ${(r.dailyRate * 100).toFixed(1)}% per game day. Your loan officer sends warm regards.`);
      return;
    }
    if (sub === 'repay') {
      if (!(amount > 0)) throw new GameError('usage: finance repay <amount>');
      const fresh = await getCompany(ctx.tx, c.id);
      if (fresh.credits < amount) throw new GameError(`You only have ${fmtCr(fresh.credits)}.`);
      const open = await ctx.tx.select().from(loans).where(and(eq(loans.companyId, c.id), eq(loans.status, 'open'))).orderBy(desc(loans.dailyRate), asc(loans.id));
      let left = amount;
      for (const l of open) {
        if (left <= 0) break;
        const pay = Math.min(left, l.principal);
        left -= pay;
        await ctx.tx.update(loans).set({ principal: l.principal - pay, status: l.principal - pay === 0 ? 'repaid' : 'open' }).where(eq(loans.id, l.id));
      }
      const paid = amount - left;
      if (paid === 0) throw new GameError('You have no open loans. Enjoy the feeling.');
      await book(ctx.tx, c.id, -paid, 'Loan repayment', ctx.now);
      ctx.out.push(`Repaid ${fmtCr(paid)}.`);
      return;
    }
    const fin = await financials(ctx.tx, c);
    const costs = await dailyCosts(ctx.tx, c.id);
    const recent = await ctx.tx.select().from(ledger).where(eq(ledger.companyId, c.id)).orderBy(desc(ledger.id)).limit(10);
    ctx.out.push(
      `Credits ${fmtCr(c.credits)}  Debt ${fmtCr(fin.debt)}  Net worth ${fmtCr(fin.netWorth)}  Rating ${c.rating}`,
      `Daily costs: wages ${fmtCr(costs.wages)}, upkeep ${fmtCr(costs.upkeep)}, interest ${fmtCr(costs.interest)} = ${fmtCr(costs.total)}`,
      `Next billing in ${eta(c.lastBilledAt.getTime() + dayMs() - ctx.now.getTime())}`,
      'Recent ledger:',
      ...recent.map((l) => `  ${(l.amount >= 0 ? '+' : '') + l.amount.toLocaleString('en-US')}`.padEnd(14) + l.reason),
    );
  },

  async jobs(ctx) {
    const c = need(ctx);
    const rows = await ctx.tx.select().from(jobs).where(and(eq(jobs.companyId, c.id), eq(jobs.status, 'running'))).orderBy(asc(jobs.endAt));
    if (!rows.length) return void ctx.out.push('No running jobs. Idle hands, idle balance sheets.');
    ctx.out.push(...table([['JOB', 'TYPE', 'ACTOR', 'ETA'], ...rows.map((j) => [`#${j.id}`, j.type, j.actor, eta(j.endAt.getTime() - ctx.now.getTime())])]));
  },

  async messages(ctx, [sub]) {
    const c = need(ctx);
    if (sub === 'read') {
      await ctx.tx.update(messages).set({ read: true }).where(eq(messages.companyId, c.id));
      return void ctx.out.push('All messages marked read.');
    }
    const rows = await ctx.tx.select().from(messages).where(eq(messages.companyId, c.id)).orderBy(desc(messages.id)).limit(10);
    for (const m of rows.reverse()) ctx.out.push(`${m.read ? ' ' : '*'} [${m.kind}] ${m.subject}`);
  },

  async save(ctx) {
    // Parsed from the raw line so the value keeps its exact spacing and quotes.
    const m = /^\s*save\s+(?:(-f)\s+)?(\S+)\s+(.+?)\s*$/i.exec(ctx.raw);
    if (!m) throw new GameError('usage: save [-f] <name> <text...>   e.g. save run1 haul ship-1 outpost-1,outpost-2 station-alpha');
    const [, force, name, value] = m as unknown as [string, string | undefined, string, string];
    if (value.length > 500) throw new GameError('Saved text is limited to 500 characters.');
    const saved = await ctx.tx.select().from(userVars).where(eq(userVars.userId, ctx.userId));
    const old = saved.find((v) => v.name.toLowerCase() === name.toLowerCase());
    const err = checkVarName(name, await entityHandles(ctx), saved.filter((v) => v !== old).map((v) => v.name));
    if (err) throw new GameError(err);
    if (!old) {
      await ctx.tx.insert(userVars).values({ userId: ctx.userId, name, value });
      return void ctx.out.push(`Saved "${name}". Type ${name} anywhere in a command to use it.`);
    }
    if (old.value === value && old.name === name) return void ctx.out.push(`"${name}" is already saved as exactly that.`);
    if (!force) {
      ctx.out.push(`"${old.name}" is already saved as: ${old.value}`);
      ctx.prompt = { question: `Replace it with: ${value}? (y/n)`, yes: `save -f ${name} ${value}` };
      return;
    }
    await ctx.tx.update(userVars).set({ name, value }).where(and(eq(userVars.userId, ctx.userId), eq(userVars.name, old.name)));
    ctx.out.push(`Replaced "${name}" (was: ${old.value}).`);
  },

  async delete(ctx, [name]) {
    if (!name) throw new GameError('usage: delete <name>');
    const gone = await ctx.tx.delete(userVars).where(and(eq(userVars.userId, ctx.userId), eq(userVars.name, name))).returning();
    if (!gone.length) throw new GameError(`Nothing saved as "${name}". See "vars".`);
    const dependents = (await ctx.tx.select().from(userVars).where(eq(userVars.userId, ctx.userId)))
      .filter((v) => renameInValue(v.value, name, '\0') !== v.value);
    ctx.out.push(`Deleted "${name}" (was: ${gone[0]!.value}).`);
    if (dependents.length) ctx.out.push(`Note: ${dependents.map((v) => v.name).join(', ')} still use${dependents.length === 1 ? 's' : ''} "${name}", which is now plain text there.`);
  },

  async rename(ctx, [from, to, extra]) {
    if (!from || !to || extra) throw new GameError('usage: rename <old> <new>');
    const saved = await ctx.tx.select().from(userVars).where(eq(userVars.userId, ctx.userId));
    const row = saved.find((v) => v.name === from);
    if (!row) throw new GameError(`Nothing saved as "${from}". See "vars".`);
    if (from === to) return void ctx.out.push(`"${from}" already has that name.`);
    const err = checkVarName(to, await entityHandles(ctx), saved.filter((v) => v !== row).map((v) => v.name));
    if (err) throw new GameError(err);
    await ctx.tx.update(userVars).set({ name: to }).where(and(eq(userVars.userId, ctx.userId), eq(userVars.name, row.name)));
    // Keep names that are built from this one working.
    const updated: string[] = [];
    for (const v of saved) {
      if (v === row) continue;
      const value = renameInValue(v.value, from, to);
      if (value === v.value) continue;
      await ctx.tx.update(userVars).set({ value }).where(and(eq(userVars.userId, ctx.userId), eq(userVars.name, v.name)));
      updated.push(v.name);
    }
    ctx.out.push(`Renamed "${from}" to "${to}".`);
    if (updated.length) ctx.out.push(`Updated ${updated.join(', ')} to use "${to}".`);
  },

  async vars(ctx) {
    const rows = await ctx.tx.select().from(userVars).where(eq(userVars.userId, ctx.userId)).orderBy(asc(userVars.createdAt));
    if (!rows.length) return void ctx.out.push('No saved names. usage: save <name> <text...>');
    ctx.out.push(...table([['NAME', 'VALUE'], ...rows.map((v) => [v.name, v.value])]));
  },

  async timescale(ctx) {
    ctx.out.push(`Time multiplier: x${getScale()} (1 real minute = ${getScale()} game minutes).`);
    ctx.out.push(devToolsEnabled() ? 'Change it with "timescale <n>" or the box in the top bar.' : 'Fixed in this build (DEV_TOOLS is off).');
  },

  async history(ctx) {
    const rows = await ctx.tx.select().from(companyHistory).where(eq(companyHistory.userId, ctx.userId)).orderBy(desc(companyHistory.endedAt));
    if (!rows.length) return void ctx.out.push('No dissolved companies. Yet.');
    for (const h of rows) ctx.out.push(`${h.companyName}: peak ${fmtCr(h.peakNetWorth)}. ${h.cause}`);
  },
};

// The old name for delete, kept so existing habits and saved lines still work.
handlers.unsave = handlers.delete!;

async function service(ctx: Ctx, action: ServiceAction, [handle, target]: string[]) {
  const c = need(ctx);
  if (!handle || !target) throw new GameError(`usage: ${action} <ship> ${action === 'replace' ? '<part>' : '<part|all>'}`);
  const [s] = await ctx.tx.select().from(ships).where(and(eq(ships.companyId, c.id), eq(ships.handle, handle)));
  if (!s) throw new GameError(`"${handle}" is not one of your ships.`);
  const r = await startService(ctx.tx, c, s, action, target.toLowerCase(), ctx.now);
  ctx.out.push(`${s.handle} is in the yard at ${s.location} for ${fmtCr(r.cost)}. Back in ~${eta(gm(r.minutes))}.`);
  for (const q of r.quotes) ctx.out.push(`  ${PARTS[q.part].name}: -> ${q.after.c}%${q.after.max < 100 ? ` (max ${q.after.max}%)` : ''}`);
  const queued = (await queuedTrips(ctx.tx, s.id)).length;
  if (queued) ctx.out.push(`Its ${queued} queued trip(s) start once it's out.`);
}

async function sell(ctx: Ctx, c: Company, [commodity, qtyStr, stationHandle]: string[]) {
  if (!commodity || !qtyStr) throw new GameError('usage: market sell <commodity> <qty|all> [station]');
  if (!(commodity in COMMODITIES)) throw new GameError(`Unknown commodity "${commodity}". Known: ${Object.keys(COMMODITIES).join(', ')}.`);
  let held = await ctx.tx.select({ inv: inventory, handle: stations.handle }).from(inventory)
    .innerJoin(stations, eq(inventory.stationId, stations.id))
    .where(and(eq(inventory.companyId, c.id), eq(inventory.commodity, commodity), sql`${inventory.qty} > 0`));
  if (stationHandle) held = held.filter((h) => h.handle === stationHandle);
  if (!held.length) throw new GameError(`You hold no ${commodity}${stationHandle ? ` at ${stationHandle}` : ''}. Haul some there first.`);
  if (held.length > 1) throw new GameError(`You hold ${commodity} at several stations; name one: ${held.map((h) => h.handle).join(', ')}.`);
  const { inv, handle } = held[0]!;
  const p = await currentPrice(ctx.tx, inv.stationId, commodity, ctx.now);
  if (!p) throw new GameError(`${handle} does not buy ${commodity}.`);
  const capLeft = p.entry.dailyCap - (await soldToday(ctx.tx, c, inv.stationId, commodity, ctx.now));
  const wanted = qtyStr === 'all' ? inv.qty : Math.floor(Number(qtyStr));
  if (!(wanted > 0)) throw new GameError('Quantity must be a positive number or "all".');
  const qty = Math.min(wanted, inv.qty, capLeft);
  if (qty <= 0) throw new GameError(`${handle} has hit today's buy cap for ${commodity}. Try again next game day or another station.`);
  const income = qty * p.price;
  await ctx.tx.update(inventory).set({ qty: inv.qty - qty }).where(and(eq(inventory.companyId, c.id), eq(inventory.stationId, inv.stationId), eq(inventory.commodity, commodity)));
  await ctx.tx.insert(sales).values({ companyId: c.id, stationId: inv.stationId, commodity, dayIndex: dayIndex(c, ctx.now), qty })
    .onConflictDoUpdate({ target: [sales.companyId, sales.stationId, sales.commodity, sales.dayIndex], set: { qty: sql`${sales.qty} + ${qty}` } });
  await book(ctx.tx, c.id, income, `Sale: ${qty} ${commodity} at ${handle}`, ctx.now);
  ctx.out.push(`Sold ${qty} ${commodity} at ${handle} for ${fmtCr(p.price)}/unit = ${fmtCr(income)}.${p.event ? ` (${p.event})` : ''}`);
  if (qty < wanted) ctx.out.push(`  ${wanted - Math.min(wanted, inv.qty) > 0 ? 'You held less than requested.' : `Daily cap reached; ${Math.min(wanted, inv.qty) - qty} units remain in your hold.`}`);
}

async function entityHandles(ctx: Ctx): Promise<string[]> {
  if (!ctx.company) return [];
  const c = ctx.company;
  const sys = await getSystem(ctx.tx, c.id);
  const [shipRows, outpostRows_, stationRows, worldRows] = await Promise.all([
    ctx.tx.select({ h: ships.handle }).from(ships).where(eq(ships.companyId, c.id)),
    ctx.tx.select({ h: outposts.handle }).from(outposts).where(eq(outposts.companyId, c.id)),
    ctx.tx.select({ h: stations.handle }).from(stations).where(eq(stations.systemId, sys.id)),
    ctx.tx.select({ h: worlds.name }).from(worlds).where(eq(worlds.systemId, sys.id)),
  ]);
  return [...shipRows, ...outpostRows_, ...stationRows, ...worldRows].map((r) => r.h);
}

export async function loadVars(userId: number): Promise<Record<string, string>> {
  const rows = await db.select().from(userVars).where(eq(userVars.userId, userId));
  return Object.fromEntries(rows.map((r) => [r.name, r.value]));
}

async function outpostRows(tx: Tx, companyId: number) {
  return tx
    .select({ o: outposts, world: worlds.name, idx: deposits.idx, resource: deposits.resource, richness: deposits.trueRichness })
    .from(outposts)
    .innerJoin(deposits, eq(outposts.depositId, deposits.id))
    .innerJoin(worlds, eq(deposits.worldId, worlds.id))
    .where(eq(outposts.companyId, companyId))
    .orderBy(asc(outposts.id));
}

/**
 * The one entry point for every action. Locks the user and company, resolves
 * everything due, then runs the command in a savepoint so a rule violation
 * rolls back the command but keeps the resolved progress.
 */
export async function executeCommand(userId: number, raw: string, opts: { readOnly?: boolean } = {}): Promise<CommandResult> {
  raw = raw.trim();
  const line = expandVars(raw, await loadVars(userId));
  let [name, ...args] = tokenize(line);
  if (!name) return { ok: true, output: [] };
  // A leading number repeats a trip: "3 queue haul ..." or "3 haul ...".
  let count = 1;
  if (/^\d+$/.test(name)) {
    count = Number(name);
    [name, ...args] = args;
    const what = name?.toLowerCase();
    if (what !== 'haul' && !(what === 'queue' && args[0]?.toLowerCase() === 'haul')) {
      return { ok: false, output: ['A leading number only repeats trips: "3 queue haul <ship> <route> <station>" or "3 haul ...".'] };
    }
    if (count < 1 || count > MAX_REPEAT) return { ok: false, output: [`Repeat between 1 and ${MAX_REPEAT} times.`] };
  }
  const handler = handlers[name.toLowerCase()];
  if (!handler) return { ok: false, output: [`Unknown command "${name}". Type "help".`] };
  if (opts.readOnly && !isReadOnly(line)) {
    return { ok: false, output: [`"${raw}" changes things, so it can't be a page. Pin read-only commands like help, vars, status, queue, market or finance.`] };
  }
  // Changing the multiplier touches every company, so it runs in its own transaction.
  if (name.toLowerCase() === 'timescale' && args[0]) {
    try {
      const r = await setTimeScale(Number(args[0]));
      return { ok: true, output: [r.from === r.to ? `Time multiplier already x${r.to}.` : `Time multiplier x${r.from} -> x${r.to}. Running jobs and timers were rescaled; game time carries on from where it was.`] };
    } catch (err) {
      if (err instanceof GameError) return { ok: false, output: [err.message] };
      throw err;
    }
  }
  return db.transaction(async (tx) => {
    const now = new Date();
    const company = await prepare(tx, userId, now);
    const ctx: Ctx = { raw, tx, userId, company, now, out: [], count };
    try {
      const run = { ...ctx, tx };
      await tx.transaction(async (sp) => { run.tx = sp; await handler(run, args); });
      return { ok: true, output: run.out, ...(run.prompt ? { prompt: run.prompt } : {}) };
    } catch (err) {
      if (err instanceof GameError) return { ok: false, output: [err.message] };
      throw err;
    }
  });
}

/** Lock, resolve, and return the user's active company (if any). */
export async function prepare(tx: Tx, userId: number, now: Date): Promise<Company | null> {
  await lockUser(tx, userId);
  const c = await activeCompany(tx, userId);
  if (!c) {
    await syncScale(tx);
    return null;
  }
  await lockCompany(tx, c.id);
  // After the lock, so a multiplier change in progress has committed.
  await syncScale(tx);
  await resolveCompany(tx, c.id, now);
  return activeCompany(tx, userId);
}
