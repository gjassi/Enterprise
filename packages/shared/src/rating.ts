import type { CreditRating } from './balance.js';

/** Credit rating from debt-to-assets. Cheap, transparent, tunable. */
export function computeRating(debt: number, grossAssets: number): CreditRating {
  if (debt <= 0) return grossAssets > 50_000 ? 'A' : 'B';
  const ratio = debt / Math.max(grossAssets, 1);
  if (ratio < 0.35) return 'A';
  if (ratio < 0.8) return 'B';
  if (ratio < 1.3) return 'C';
  return 'D';
}
