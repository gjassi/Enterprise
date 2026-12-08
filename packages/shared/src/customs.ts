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
  { id: 'wallpaper.remnant', kind: 'wallpaper', ref: 'remnant', name: 'Remnant', blurb: 'The glowing shell of a dead star, with a pulsar spinning at its heart.', listPrice: 120 * CC_UNITS },
  { id: 'wallpaper.giant', kind: 'wallpaper', ref: 'giant', name: 'Ringed Giant', blurb: 'A banded gas giant and its rings, with a small moon keeping watch.', listPrice: 140 * CC_UNITS },
  { id: 'wallpaper.warp', kind: 'wallpaper', ref: 'warp', name: 'Warp Lane', blurb: 'Starlight stretched into streaks at the moment of the jump.', listPrice: 160 * CC_UNITS },
  { id: 'wallpaper.dyson', kind: 'wallpaper', ref: 'dyson', name: 'Dyson Swarm', blurb: 'A star caged in orbiting collector rings, with habitats catching its light.', listPrice: 200 * CC_UNITS },
  { id: 'wallpaper.blackhole', kind: 'wallpaper', ref: 'blackhole', name: 'Event Horizon', blurb: 'A black hole wrapped in its burning disk, bending light around its edge.', listPrice: 250 * CC_UNITS },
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
