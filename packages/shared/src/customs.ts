/**
 * Customs: cosmetics bought with CosmoCoin. Each item unlocks one theme or
 * wallpaper for good. Prices here are list prices; the server's quote()
 * decides what an item costs right now (today it just returns the list price),
 * and the client always shows the quoted price, never this table.
 */
import type { OsState, ThemeId, WallpaperId } from './os.js';
import { CC_UNITS } from './wallet.js';

export type CustomsItem =
  | { id: string; kind: 'theme'; ref: ThemeId; name: string; blurb: string; listPrice: number }
  | { id: string; kind: 'wallpaper'; ref: WallpaperId; name: string; blurb: string; listPrice: number };

export const CUSTOMS_ITEMS: readonly CustomsItem[] = [
  { id: 'theme.amber', kind: 'theme', ref: 'amber', name: 'Amber Phosphor', blurb: 'Warm amber monochrome on the classic CRT hardware.', listPrice: 40 * CC_UNITS },
  { id: 'theme.ice', kind: 'theme', ref: 'ice', name: 'Ice Terminal', blurb: 'Cold cyan phosphor with graphite hardware.', listPrice: 40 * CC_UNITS },
  { id: 'wallpaper.aurora', kind: 'wallpaper', ref: 'aurora', name: 'Aurora', blurb: 'Green and violet curtains over a dark sky.', listPrice: 15 * CC_UNITS },
  { id: 'wallpaper.scanlines', kind: 'wallpaper', ref: 'scanlines', name: 'Scanlines', blurb: 'A warm CRT glow, seen up close.', listPrice: 15 * CC_UNITS },
];

export const customsItem = (id: string) => CUSTOMS_ITEMS.find((i) => i.id === id);

/** The item that sells a theme or wallpaper, or undefined if it's free. */
export function itemFor(kind: 'theme' | 'wallpaper', ref: string): CustomsItem | undefined {
  return CUSTOMS_ITEMS.find((i) => i.kind === kind && i.ref === ref);
}

export function isLocked(owned: readonly string[], kind: 'theme' | 'wallpaper', ref: string): boolean {
  const item = itemFor(kind, ref);
  return !!item && !owned.includes(item.id);
}

/** Fall back from anything paid and not owned (a stale or hand-made state). */
export function enforceOwnership(s: OsState, owned: readonly string[]): OsState {
  const theme = isLocked(owned, 'theme', s.theme) ? 'default' : s.theme;
  const wallpaper = isLocked(owned, 'wallpaper', s.wallpaper) ? 'horizon' : s.wallpaper;
  return theme === s.theme && wallpaper === s.wallpaper ? s : { ...s, theme, wallpaper };
}

/** What the client sees: every item with its current price, and what the user owns. */
export interface CustomsView {
  items: { id: string; price: number }[];
  owned: string[];
}
