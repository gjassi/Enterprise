/**
 * Lucky Nebula: a 3-reel, 1-line slot machine played with CosmoCoin.
 *
 * Odds are exact by construction. A spin first picks an outcome: one of the
 * winning lines below, or a loss. Each winning line has a fixed multiplier
 * and a share of the machine's return; at house edge e its chance is
 * share × (1 − e) / multiplier, so the expected return is exactly 1 − e
 * (shares sum to 1). A loss then shows three random symbols that don't line up.
 * Payouts are whole multiples of a whole-CC bet, and no line pays 1×, so every
 * spin either wins or loses.
 */

export const NEBULA_SYMBOLS = ['stardust', 'moon', 'planet', 'comet', 'rocket', 'nebula'] as const;
export type NebulaSymbol = (typeof NEBULA_SYMBOLS)[number];

export const NEBULA_SYMBOL_NAMES: Record<NebulaSymbol, string> = {
  stardust: 'Stardust',
  moon: 'Moon',
  planet: 'Ringed Planet',
  comet: 'Comet',
  rocket: 'Rocket',
  nebula: 'Nebula',
};

/** Three of a kind on the line. share = this line's part of the total return. */
export const NEBULA_PAYTABLE: readonly { symbol: NebulaSymbol; multiplier: number; share: number }[] = [
  { symbol: 'nebula', multiplier: 100, share: 0.07 },
  { symbol: 'rocket', multiplier: 40, share: 0.08 },
  { symbol: 'comet', multiplier: 20, share: 0.12 },
  { symbol: 'planet', multiplier: 10, share: 0.18 },
  { symbol: 'moon', multiplier: 5, share: 0.25 },
  { symbol: 'stardust', multiplier: 3, share: 0.3 },
];

/** Bet chips, in whole CC. */
export const NEBULA_CHIPS = [1, 5, 10, 25] as const;
export const NEBULA_MAX_EDGE = 0.5;

export interface NebulaLine { symbol: NebulaSymbol; multiplier: number; chance: number }
export interface NebulaInfo {
  chips: readonly number[];
  edge: number;
  /** Expected return per CC bet (1 − edge). */
  rtp: number;
  lines: NebulaLine[];
  /** Balance in CC minor units, or null without a CosmoBank account. */
  balance: number | null;
}
export interface NebulaSpin {
  reels: [NebulaSymbol, NebulaSymbol, NebulaSymbol];
  bet: number; // whole CC
  multiplier: number; // 0 on a loss
  /** Net change in minor units (negative on a loss). */
  net: number;
  balance: number;
}

export const clampEdge = (e: number) => (Number.isFinite(e) ? Math.min(NEBULA_MAX_EDGE, Math.max(0, e)) : 0);

/** The winning lines and their chances at a given house edge. */
export function nebulaLines(edge: number): NebulaLine[] {
  const keep = 1 - clampEdge(edge);
  return NEBULA_PAYTABLE.map((l) => ({ symbol: l.symbol, multiplier: l.multiplier, chance: (l.share * keep) / l.multiplier }));
}

/**
 * Resolve a spin from uniform random numbers in [0, 1): u picks the outcome,
 * pickLoss(n) returns an integer in [0, n) to choose a losing display.
 */
export function nebulaOutcome(edge: number, u: number, pickLoss: (n: number) => number): { reels: NebulaSpin['reels']; multiplier: number } {
  let acc = 0;
  for (const l of nebulaLines(edge)) {
    acc += l.chance;
    if (u < acc) return { reels: [l.symbol, l.symbol, l.symbol], multiplier: l.multiplier };
  }
  // A loss: any of the 6³ − 6 combinations that aren't three of a kind, equally likely.
  const n = NEBULA_SYMBOLS.length;
  let i = pickLoss(n ** 3 - n);
  for (let c = 0; c < n ** 3; c++) {
    const a = Math.floor(c / (n * n)), b = Math.floor(c / n) % n, d = c % n;
    if (a === b && b === d) continue;
    if (i-- === 0) return { reels: [NEBULA_SYMBOLS[a]!, NEBULA_SYMBOLS[b]!, NEBULA_SYMBOLS[d]!], multiplier: 0 };
  }
  throw new Error('unreachable');
}
