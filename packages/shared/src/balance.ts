/**
 * Every tunable number lives here. Durations are in GAME minutes; the server
 * converts them to real time using TIME_SCALE.
 */

export const COMMODITIES = {
  iron: { name: 'Iron ore', tier: 1, basePrice: 14 },
  nickel: { name: 'Nickel', tier: 1, basePrice: 19 },
  ice: { name: 'Water ice', tier: 1, basePrice: 10 },
  copper: { name: 'Copper', tier: 2, basePrice: 28 },
  silicates: { name: 'Silicates', tier: 2, basePrice: 16 },
  lithium: { name: 'Lithium', tier: 2, basePrice: 42 },
} as const;
export type Commodity = keyof typeof COMMODITIES;
export const COMMODITY_IDS = Object.keys(COMMODITIES) as Commodity[];

export const WORLD_TYPES = ['rocky', 'ice moon', 'asteroid belt'] as const;
export type WorldType = (typeof WORLD_TYPES)[number];

/** Which resources each world type tends to hold. */
export const WORLD_RESOURCES: Record<WorldType, Commodity[]> = {
  rocky: ['iron', 'nickel', 'copper', 'silicates'],
  'ice moon': ['ice', 'ice', 'lithium', 'silicates'],
  'asteroid belt': ['iron', 'nickel', 'nickel', 'copper', 'lithium'],
};

export const START = {
  credits: 5_000,
  loan: 20_000,
  rating: 'B' as CreditRating,
};

export const SHIP_CLASSES = {
  hauler: { name: 'Mule-class hauler', capacity: 150, price: 14_000, upkeep: 120 },
  probe: { name: 'Pathfinder Mk1 probe', capacity: 0, price: 6_000, upkeep: 60, margin: 0.35 },
} as const;
export type ShipClass = keyof typeof SHIP_CLASSES;

export const COSTS = {
  surveyBase: 250,
  surveyPerAu: 60,
  claimFee: 1_500,
  outpostBuild: 12_000,
  haulBase: 60,
  haulPerAu: 40,
};

export const DAILY = {
  wages: 300,
  outpostUpkeep: 200,
};

export const OUTPOST = {
  /** Game minutes per extraction cycle. */
  cycleMinutes: 10,
  /** Units per cycle at richness 1.0. */
  baseYield: 2,
  capacity: 600,
};

export const DURATIONS = {
  surveyMin: 5,
  surveyMax: 30,
  buildMin: 30,
  buildMax: 120,
  /** Haul leg time = legBase + legPerAu * distance travelled. */
  legBase: 10,
  legPerAu: 22,
  loadMinutes: 5,
};

export const GAME_DAY_MINUTES = 24 * 60;
/** Balance below -creditLimit for this long means bankruptcy. */
export const INSOLVENCY_GRACE_MINUTES = 24 * 60;

export type CreditRating = 'A' | 'B' | 'C' | 'D';
export const RATINGS: Record<CreditRating, { creditLimit: number; maxDebt: number; dailyRate: number }> = {
  A: { creditLimit: 10_000, maxDebt: 80_000, dailyRate: 0.008 },
  B: { creditLimit: 5_000, maxDebt: 45_000, dailyRate: 0.012 },
  C: { creditLimit: 2_000, maxDebt: 25_000, dailyRate: 0.02 },
  D: { creditLimit: 0, maxDebt: 0, dailyRate: 0.03 },
};

export const MARKET = {
  /** Per-station, per-commodity, per-game-day sale cap. */
  dailyCap: 600,
  /** Price uplift per AU of station distance from the star. */
  distanceBonusPerAu: 0.05,
  /** Chance per station per game day of a scheduled price event. */
  eventChance: 0.6,
  eventHours: 6,
};

/** Assets count at this fraction of their price toward net worth. */
export const ASSET_RESALE = 0.5;
