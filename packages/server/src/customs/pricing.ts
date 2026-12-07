/**
 * What a Customs item costs right now. Everything that shows or charges a
 * price asks here, so switching to dynamic pricing (time of day, demand, sales)
 * means changing only this function. Keep it deterministic for a given input:
 * the buy endpoint checks the price the user saw against a fresh quote.
 */
import type { CustomsItem } from '@enterprise/shared';

export interface QuoteContext {
  now: Date;
  userId: number;
}

/** Price in CC minor units. Fixed for now: the list price. */
export function quote(item: CustomsItem, _ctx: QuoteContext): number {
  return item.listPrice;
}
