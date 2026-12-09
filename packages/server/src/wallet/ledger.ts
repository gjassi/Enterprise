/**
 * The CosmoCoin ledger: the only code that changes a CC balance.
 *
 * Callers pass a transaction, so a purchase or a prize can commit together
 * with whatever it buys or wins. Every change is one posting: a signed amount
 * in minor units, a kind from WALLET_KINDS and a memo. A posting with a ref is
 * applied at most once per user, so retries and double clicks are safe.
 */
import { randomInt } from 'node:crypto';
import { and, desc, eq, like, lt, sql } from 'drizzle-orm';
import {
  CC_MAX_POSTING, CC_OPENING_DEPOSIT, WALLET_KINDS, formatCC,
  type WalletAccount, type WalletEntry, type WalletKind, type WalletView,
} from '@enterprise/shared';
import type { Tx } from '../db/client.js';
import { walletAccounts, walletEntries } from '../db/schema.js';

/** A refusal shown to the user as-is (no account, not enough CC, bad amount). */
export class WalletError extends Error {}

export interface Posting {
  /** Signed minor units: positive credits the account, negative debits it. */
  amount: number;
  kind: WalletKind;
  memo?: string;
  /** Idempotency key, unique per user. Posting the same ref again returns the first entry unchanged. */
  ref?: string;
}

const MEMO_MAX = 120;
const PAGE = 50;

type EntryRow = typeof walletEntries.$inferSelect;
const toEntry = (r: EntryRow): WalletEntry => ({
  id: r.id, at: r.at.getTime(), kind: r.kind as WalletKind, memo: r.memo, amount: r.amount, balanceAfter: r.balanceAfter,
});

function newAccountNumber(): string {
  const block = () => String(randomInt(0, 10_000)).padStart(4, '0');
  return `${block()}-${block()}-${block()}`;
}

/**
 * The user's account, or null. lock: hold the row until the transaction ends,
 * so a check made now (e.g. "can they cover this bet?") still holds when posting.
 */
export async function getAccount(tx: Tx, userId: number, opts: { lock?: boolean } = {}): Promise<WalletAccount | null> {
  const q = tx.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
  const [a] = opts.lock ? await q.for('update') : await q;
  return a ? { number: a.number, openedAt: a.openedAt.getTime(), balance: a.balance } : null;
}

/** Open the user's account and credit the opening deposit. Opening twice changes nothing. */
export async function openAccount(tx: Tx, userId: number, now = new Date()): Promise<WalletAccount> {
  for (let attempt = 0; ; attempt++) {
    const number = newAccountNumber();
    const inserted = await tx.insert(walletAccounts).values({ userId, number, openedAt: now })
      .onConflictDoNothing().returning({ userId: walletAccounts.userId });
    if (inserted.length) break;
    // Either the user already has an account, or the random number was taken: tell them apart.
    if (await getAccount(tx, userId)) break;
    if (attempt >= 5) throw new Error('Could not allocate an account number.');
  }
  await post(tx, userId, { amount: CC_OPENING_DEPOSIT, kind: 'opening', ref: 'opening' }, now);
  return (await getAccount(tx, userId))!;
}

/** Apply one posting. Refuses anything that would take the balance below zero. */
export async function post(tx: Tx, userId: number, p: Posting, now = new Date()): Promise<{ entry: WalletEntry; duplicate: boolean }> {
  if (!Number.isSafeInteger(p.amount) || p.amount === 0 || Math.abs(p.amount) > CC_MAX_POSTING) {
    throw new WalletError(`Amount must be a non-zero whole number of CC cents up to ${formatCC(CC_MAX_POSTING)}.`);
  }
  if (!(p.kind in WALLET_KINDS)) throw new WalletError(`Unknown entry kind "${p.kind}".`);

  // Lock the account row: postings for one user run one at a time.
  const [acct] = await tx.select().from(walletAccounts).where(eq(walletAccounts.userId, userId)).for('update');
  if (!acct) throw new WalletError('You don’t have a CosmoCoin account yet.');

  if (p.ref) {
    const [prev] = await tx.select().from(walletEntries).where(and(eq(walletEntries.userId, userId), eq(walletEntries.ref, p.ref)));
    if (prev) return { entry: toEntry(prev), duplicate: true };
  }

  const balanceAfter = acct.balance + p.amount;
  if (balanceAfter < 0) {
    throw new WalletError(`Insufficient funds: this needs ${formatCC(-p.amount)} and the balance is ${formatCC(acct.balance)}.`);
  }
  await tx.update(walletAccounts).set({ balance: balanceAfter }).where(eq(walletAccounts.userId, userId));
  const [row] = await tx.insert(walletEntries).values({
    userId, amount: p.amount, balanceAfter, kind: p.kind,
    memo: (p.memo ?? '').trim().slice(0, MEMO_MAX), ref: p.ref ?? null, at: now,
  }).returning();
  return { entry: toEntry(row!), duplicate: false };
}

/** Account plus one page of the statement, newest first. */
export async function walletView(tx: Tx, userId: number, before?: number): Promise<WalletView> {
  const account = await getAccount(tx, userId);
  if (!account) return { account: null, entries: [], more: false };
  const where = before ? and(eq(walletEntries.userId, userId), lt(walletEntries.id, before)) : eq(walletEntries.userId, userId);
  const rows = await tx.select().from(walletEntries).where(where).orderBy(desc(walletEntries.id)).limit(PAGE + 1);
  return { account, entries: rows.slice(0, PAGE).map(toEntry), more: rows.length > PAGE };
}

/** For tests and checks: the balance must equal the sum of the entries. */
export async function entriesTotal(tx: Tx, userId: number): Promise<number> {
  const [r] = await tx.select({ total: sql<string>`coalesce(sum(${walletEntries.amount}), 0)` }).from(walletEntries)
    .where(eq(walletEntries.userId, userId));
  return Number(r!.total);
}

/**
 * Refs of the user's entries that start with prefix (e.g. "halt:"), for
 * features that settle once per ref and read back what they've paid.
 */
export async function refsWithPrefix(tx: Tx, userId: number, prefix: string): Promise<string[]> {
  const pattern = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await tx.select({ ref: walletEntries.ref }).from(walletEntries)
    .where(and(eq(walletEntries.userId, userId), like(walletEntries.ref, pattern)));
  return rows.flatMap((r) => (r.ref ? [r.ref] : []));
}
