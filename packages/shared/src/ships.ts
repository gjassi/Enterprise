/**
 * Ship parts: what each part does, how it wears, what wear costs you, and what
 * maintenance does. Pure rules shared by the server (which applies them) and
 * the client (which previews them). To add a part, add its id to PART_IDS, a
 * spec to PARTS, list it in PART_SETS for the classes that carry it, and give
 * it a shape in the client's ship diagram. Existing ships get it fresh.
 */
import { Rng } from './rng.js';

export const PART_IDS = ['hull', 'engines', 'reactor', 'hold', 'nav'] as const;
export type PartId = (typeof PART_IDS)[number];

/** Condition and the most it can be brought back to without replacing the part. Both 0-100. */
export interface PartState { c: number; max: number }
export type Parts = Partial<Record<PartId, PartState>>;

export interface PartSpec {
  name: string;
  /** What the part is for, in one line. */
  role: string;
  /** What wear does, in one line. */
  effect: string;
  /** Share of the overall condition. Critical parts weigh more. */
  weight: number;
  /** Value of a new part; maintenance prices scale from it. */
  value: number;
  /** Wear per trip: a flat amount, plus per AU flown, plus per unit of cargo carried. */
  wear: { trip: number; perAu: number; perUnit: number };
  /** At 0% the ship cannot fly. */
  critical: boolean;
}

export const PARTS: Record<PartId, PartSpec> = {
  hull: {
    name: 'Hull', role: 'Structure and shielding.', effect: 'At 0% the ship is grounded. (Hazards will hit a weak hull harder.)',
    weight: 3, value: 4_000, wear: { trip: 0.5, perAu: 0.15, perUnit: 0 }, critical: true,
  },
  engines: {
    name: 'Engines', role: 'Thrust.', effect: 'Below 70%, every leg takes longer (up to +60%). At 0% the ship is grounded.',
    weight: 2, value: 3_500, wear: { trip: 0.8, perAu: 0.3, perUnit: 0 }, critical: true,
  },
  reactor: {
    name: 'Reactor', role: 'Power for every system.', effect: 'Below 70%, fuel costs more (up to +80%). At 0% the ship is grounded.',
    weight: 2.5, value: 3_000, wear: { trip: 0.7, perAu: 0.2, perUnit: 0 }, critical: true,
  },
  hold: {
    name: 'Cargo hold', role: 'Carries ore.', effect: 'Below 70%, less of the hold is usable (down to half).',
    weight: 1, value: 1_500, wear: { trip: 0.3, perAu: 0, perUnit: 0.006 }, critical: false,
  },
  nav: {
    name: 'Navigation', role: 'Plotting and sensors.', effect: 'Below 70%, routes detour (legs up to +30% longer). (Will raise hazard odds.)',
    weight: 1, value: 2_000, wear: { trip: 0.4, perAu: 0.1, perUnit: 0 }, critical: false,
  },
};

/** Which parts each ship class carries. Probes have none yet. */
export const PART_SETS: Record<'hauler' | 'probe', readonly PartId[]> = {
  hauler: PART_IDS,
  probe: [],
};

/** Condition bands, shared by text and diagram. */
export const BANDS = { good: 70, worn: 40 } as const;
export type Band = 'good' | 'worn' | 'poor' | 'failed';
export function band(c: number): Band {
  if (c <= 0) return 'failed';
  if (c >= BANDS.good) return 'good';
  if (c >= BANDS.worn) return 'worn';
  return 'poor';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const fresh = (): PartState => ({ c: 100, max: 100 });

/** Read stored parts for a class: fills in missing parts as new and clamps bad values. */
export function readParts(raw: unknown, cls: 'hauler' | 'probe'): Required<Pick<Parts, PartId>> & Parts {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, Partial<PartState>>;
  const out: Parts = {};
  for (const id of PART_SETS[cls]) {
    const p = src[id];
    const max = typeof p?.max === 'number' && Number.isFinite(p.max) ? clamp(p.max, 0, 100) : 100;
    const c = typeof p?.c === 'number' && Number.isFinite(p.c) ? clamp(p.c, 0, max) : max;
    out[id] = { c: round1(c), max: round1(max) };
  }
  return out as Required<Pick<Parts, PartId>> & Parts;
}

/** Parts the ship actually has, in display order. */
export const partList = (parts: Parts) => PART_IDS.filter((id) => parts[id]).map((id) => ({ id, ...parts[id]! }));

/** Any part at or below this caps the overall at the top of the poor band, so one broken part is never hidden. */
export const OVERALL_CAP_BELOW = 25;

/** Weighted average of the parts; 100 for a ship with no parts. */
export function overall(parts: Parts): number {
  const list = partList(parts);
  if (!list.length) return 100;
  const w = list.reduce((a, p) => a + PARTS[p.id].weight, 0);
  let v = list.reduce((a, p) => a + p.c * PARTS[p.id].weight, 0) / w;
  if (list.some((p) => p.c < OVERALL_CAP_BELOW)) v = Math.min(v, BANDS.worn - 1);
  return Math.round(v);
}

/** 0 at or above the good band, rising to 1 at 0% condition. */
const decline = (c: number) => clamp((BANDS.good - c) / BANDS.good, 0, 1);

export interface Effects {
  /** Multiplies every leg's flight time (engines and navigation). */
  time: number;
  /** Multiplies fuel cost (reactor). */
  fuel: number;
  /** Multiplies usable hold capacity (cargo hold). */
  capacity: number;
  /** Parts at 0% that stop the ship flying. */
  grounded: PartId[];
}

export function effects(parts: Parts): Effects {
  const c = (id: PartId) => parts[id]?.c ?? 100;
  return {
    time: round2((1 + 0.6 * decline(c('engines'))) * (1 + 0.3 * decline(c('nav')))),
    fuel: round2(1 + 0.8 * decline(c('reactor'))),
    capacity: round2(1 - 0.5 * decline(c('hold'))),
    grounded: partList(parts).filter((p) => PARTS[p.id].critical && p.c <= 0).map((p) => p.id),
  };
}
function round2(v: number) { return Math.round(v * 100) / 100; }

/** Wear from one finished trip. Each part varies ±30% around its rate, from the trip's seed. */
export function tripWear(parts: Parts, trip: { au: number; units: number; seed: number }): Parts {
  const rng = new Rng(trip.seed ^ 0x5bd1e995);
  const out: Parts = {};
  for (const p of partList(parts)) {
    const w = PARTS[p.id].wear;
    const amount = (w.trip + w.perAu * trip.au + w.perUnit * trip.units) * rng.range(0.7, 1.3);
    out[p.id] = { c: round1(Math.max(0, p.c - amount)), max: p.max };
  }
  return out;
}

/** Maintenance: repair is cheap but each one lowers the part's max; restore returns it to max; replace fits a new part. */
export const SERVICE_ACTIONS = ['repair', 'restore', 'replace'] as const;
export type ServiceAction = (typeof SERVICE_ACTIONS)[number];

export const SERVICE = {
  repair: { share: 0.6, maxLoss: 3, priceRate: 0.25, fee: 50, minutes: 120, perPoint: 3 },
  restore: { priceRate: 0.55, fee: 200, minutes: 360, perPoint: 6 },
  replace: { priceRate: 0.8, minutes: 720 },
  /** A part's max never drops below this from repairs. */
  maxFloor: 40,
} as const;

export interface ServiceQuote { action: ServiceAction; part: PartId; cost: number; minutes: number; after: PartState }

/** Price, game-time and result of one action on one part, or a reason it makes no sense. */
export function quote(action: ServiceAction, part: PartId, state: PartState): ServiceQuote | { refused: string } {
  const spec = PARTS[part];
  if (action === 'replace') {
    if (state.c >= 100 && state.max >= 100) return { refused: `${spec.name} is already new.` };
    return { action, part, cost: Math.round(spec.value * SERVICE.replace.priceRate), minutes: SERVICE.replace.minutes, after: fresh() };
  }
  const gap = state.max - state.c;
  if (gap < 0.5) {
    return { refused: state.max < 100 ? `${spec.name} is at its ${state.max}% max. Only replacing it goes higher.` : `${spec.name} is in perfect condition.` };
  }
  if (action === 'repair') {
    const r = SERVICE.repair;
    const max = Math.max(SERVICE.maxFloor, round1(state.max - r.maxLoss));
    return {
      action, part, cost: Math.round(r.fee + spec.value * r.priceRate * (gap / 100)), minutes: Math.round(r.minutes + r.perPoint * gap),
      after: { c: round1(Math.min(max, state.c + r.share * gap)), max },
    };
  }
  const r = SERVICE.restore;
  return {
    action, part, cost: Math.round(r.fee + spec.value * r.priceRate * (gap / 100)), minutes: Math.round(r.minutes + r.perPoint * gap),
    after: { c: state.max, max: state.max },
  };
}

/** Ship handles start with "ship-"; a ship is docked when idle at a station. */
export const isStationHandle = (location: string) => location.startsWith('station-');

/** What this part's condition is doing to the ship right now, or null if nothing. */
export function impact(id: PartId, c: number): string | null {
  if (c <= 0 && PARTS[id].critical) return 'grounded';
  const d = decline(c);
  if (!d) return null;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  switch (id) {
    case 'engines': return `legs +${pct(0.6 * d)}`;
    case 'nav': return `legs +${pct(0.3 * d)}`;
    case 'reactor': return `fuel +${pct(0.8 * d)}`;
    case 'hold': return `hold -${pct(0.5 * d)}`;
    default: return null;
  }
}
