/**
 * CosmoCoin (CC): a personal currency, entirely separate from company credits.
 *
 * Amounts are integer minor units (1 CC = 100 units) everywhere; only
 * formatCC turns them into text. The server's wallet ledger is the only code
 * that changes a balance: anything that earns or spends CC (a shop, a game, a
 * reward) calls it with a signed amount and an entry kind. A shop works out
 * its price first and posts that number, so how prices are set (fixed now,
 * dynamic later) never touches the ledger.
 */

export const CC_UNITS = 100;
/** Credited once when the account is opened. */
export const CC_OPENING_DEPOSIT = 100 * CC_UNITS;
/** Largest single posting (sanity cap, also for dev adjustments). */
export const CC_MAX_POSTING = 1_000_000 * CC_UNITS;

/**
 * Every kind of entry and how a statement labels it. Add a kind here when a
 * new feature starts earning or spending CC.
 */
export const WALLET_KINDS = {
  opening: 'Opening deposit',
  adjustment: 'Adjustment',
  purchase: 'Purchase',
  slots: 'Lucky Nebula',
  blackjack: 'Nebula Blackjack',
  bounty: 'Halting Bureau bounty',
} as const;
export type WalletKind = keyof typeof WALLET_KINDS;

export interface WalletAccount {
  number: string;
  openedAt: number;
  balance: number;
}

export interface WalletEntry {
  id: number;
  at: number;
  kind: WalletKind;
  memo: string;
  /** Signed, minor units. */
  amount: number;
  balanceAfter: number;
}

export interface WalletView {
  account: WalletAccount | null;
  /** Newest first. */
  entries: WalletEntry[];
  /** More, older entries exist; ask again with before = the last id. */
  more: boolean;
}

/** "CC 1,234.50"; signed: "+CC 12.00" / "−CC 12.00". */
export function formatCC(units: number, opts: { signed?: boolean } = {}): string {
  const abs = Math.abs(Math.trunc(units));
  const whole = Math.floor(abs / CC_UNITS).toLocaleString('en-US');
  const frac = String(abs % CC_UNITS).padStart(2, '0');
  const sign = units < 0 ? '−' : opts.signed && units > 0 ? '+' : '';
  return `${sign}CC ${whole}.${frac}`;
}

/** Parse "12", "12.5", "-3.25" (CC) into minor units, or null. */
export function parseCC(text: string): number | null {
  const m = /^\s*([+-]?)(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const units = Number(m[2]) * CC_UNITS + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -units : units;
}
