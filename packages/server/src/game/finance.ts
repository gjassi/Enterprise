import { and, eq, sql } from 'drizzle-orm';
import { ASSET_RESALE, COMMODITIES, COSTS, DAILY, RATINGS, SHIP_CLASSES, computeRating, type Commodity, type CreditRating } from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import { companies, inventory, ledger, loans, outposts, ships } from '../db/schema.js';
import { GameError } from './errors.js';
import { fmtCr } from './time.js';

export type Company = typeof companies.$inferSelect;

export async function getCompany(tx: Tx, id: number): Promise<Company> {
  const [c] = await tx.select().from(companies).where(eq(companies.id, id));
  if (!c) throw new Error(`company ${id} missing`);
  return c;
}

/** Book an amount (positive income, negative cost) to the ledger and balance. */
export async function book(tx: Tx, companyId: number, amount: number, reason: string, at: Date) {
  amount = Math.round(amount);
  if (amount === 0) return;
  await tx.insert(ledger).values({ companyId, amount, reason, at });
  await tx.update(companies).set({ credits: sql`${companies.credits} + ${amount}` }).where(eq(companies.id, companyId));
}

/** Spend money a player chose to spend. Refuses to go past the credit limit. */
export async function spend(tx: Tx, companyId: number, amount: number, reason: string, at: Date) {
  const c = await getCompany(tx, companyId);
  const limit = RATINGS[c.rating].creditLimit;
  if (c.credits - amount < -limit) {
    throw new GameError(`Insufficient funds: ${reason} costs ${fmtCr(amount)}, you have ${fmtCr(c.credits)} and a credit limit of ${fmtCr(limit)}.`);
  }
  await book(tx, companyId, -amount, reason, at);
}

export async function openDebt(tx: Tx, companyId: number): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${loans.principal}), 0)::int` })
    .from(loans)
    .where(and(eq(loans.companyId, companyId), eq(loans.status, 'open')));
  return row?.total ?? 0;
}

export async function grossAssets(tx: Tx, companyId: number): Promise<number> {
  const shipRows = await tx.select({ class: ships.class }).from(ships).where(eq(ships.companyId, companyId));
  const outpostRows = await tx.select({ id: outposts.id }).from(outposts).where(eq(outposts.companyId, companyId));
  const inv = await tx.select().from(inventory).where(eq(inventory.companyId, companyId));
  let total = 0;
  for (const s of shipRows) total += SHIP_CLASSES[s.class].price * ASSET_RESALE;
  total += outpostRows.length * COSTS.outpostBuild * ASSET_RESALE;
  for (const i of inv) total += i.qty * COMMODITIES[i.commodity as Commodity].basePrice;
  return Math.round(total);
}

export async function financials(tx: Tx, c: Company) {
  const debt = await openDebt(tx, c.id);
  const gross = await grossAssets(tx, c.id);
  const netWorth = c.credits + gross - debt;
  const rating: CreditRating = computeRating(debt, Math.max(0, c.credits) + gross);
  return { debt, gross, netWorth, rating };
}

export async function dailyCosts(tx: Tx, companyId: number) {
  const shipRows = await tx.select({ class: ships.class }).from(ships).where(eq(ships.companyId, companyId));
  const outpostCount = (await tx.select({ id: outposts.id }).from(outposts).where(eq(outposts.companyId, companyId))).length;
  const openLoans = await tx.select().from(loans).where(and(eq(loans.companyId, companyId), eq(loans.status, 'open')));
  const upkeep = shipRows.reduce((n, s) => n + SHIP_CLASSES[s.class].upkeep, 0) + outpostCount * DAILY.outpostUpkeep;
  const interest = openLoans.reduce((n, l) => n + Math.round(l.principal * l.dailyRate), 0);
  return { wages: DAILY.wages, upkeep, interest, total: DAILY.wages + upkeep + interest };
}
