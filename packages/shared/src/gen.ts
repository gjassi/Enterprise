import { Rng, hashSeed } from './rng.js';
import { COMMODITIES, COMMODITY_IDS, MARKET, WORLD_RESOURCES, WORLD_TYPES, type Commodity, type WorldType } from './balance.js';

export interface GenDeposit { idx: number; resource: Commodity; richness: number }
export interface GenWorld { name: string; type: WorldType; distance: number; hazard: number; deposits: GenDeposit[] }
export interface GenStation {
  handle: string;
  name: string;
  distance: number;
  prices: { commodity: Commodity; basePrice: number; dailyCap: number }[];
}
export interface GenSystem { name: string; worlds: GenWorld[]; stations: GenStation[] }

const SYSTEM_NAMES = ['KEPLER', 'TAU-CETI', 'GLIESE', 'ROSS', 'WOLF', 'LACAILLE', 'LUYTEN', 'TEEGARDEN', 'BARNARD', 'KAPTEYN'];
const STATION_NAMES: [string, string][] = [
  ['station-alpha', 'Alpha Exchange (Home)'],
  ['station-beta', 'Beta Commodities Depot'],
];

export function generateSystem(seed: number): GenSystem {
  const rng = new Rng(hashSeed('system', seed));
  const name = rng.pick(SYSTEM_NAMES);
  const worldCount = rng.int(4, 6);
  const worlds: GenWorld[] = [];
  let distance = 0.4;
  for (let i = 0; i < worldCount; i++) {
    distance += rng.range(0.4, 1.3);
    const type = rng.pick(WORLD_TYPES);
    // Farther worlds are richer and riskier.
    const hazard = Math.min(5, Math.max(1, Math.round(distance / 1.6 + rng.range(-0.6, 1.4))));
    const depositCount = rng.int(2, 4);
    const deposits: GenDeposit[] = [];
    for (let d = 0; d < depositCount; d++) {
      const resource = rng.pick(WORLD_RESOURCES[type]);
      const richness = round2(rng.range(0.3, 1.2) + distance * rng.range(0, 0.25));
      deposits.push({ idx: d + 1, resource, richness });
    }
    worlds.push({ name: `${name}-${i + 1}${String.fromCharCode(65 + rng.int(0, 3))}`, type, distance: round2(distance), hazard, deposits });
  }
  const stations: GenStation[] = STATION_NAMES.map(([handle, sname], i) => {
    const sdist = i === 0 ? 1.0 : round2(rng.range(2.6, 4.2));
    const accepted = COMMODITY_IDS.filter((c) => i === 0 || COMMODITIES[c].tier >= 1 && rng.chance(0.8));
    return {
      handle,
      name: sname,
      distance: sdist,
      prices: accepted.map((commodity) => ({
        commodity,
        basePrice: Math.round(COMMODITIES[commodity].basePrice * rng.range(0.85, 1.2) * (1 + MARKET.distanceBonusPerAu * sdist)),
        dailyCap: MARKET.dailyCap,
      })),
    };
  });
  return { name, worlds, stations };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const NAME_A = ['Stellar', 'Orbital', 'Galactic', 'Meridian', 'Quantum', 'Helios', 'Apex', 'Vector', 'Nimbus', 'Cobalt'];
const NAME_B = ['Extraction', 'Holdings', 'Mining', 'Resources', 'Dynamics', 'Logistics', 'Minerals', 'Ventures'];
const NAME_C = ['Ltd', 'Inc', 'Group', 'Corp', 'plc', 'Consolidated'];

export function generateCompanyName(seed: number): string {
  const rng = new Rng(hashSeed('name', seed));
  return `${rng.pick(NAME_A)} ${rng.pick(NAME_B)} ${rng.pick(NAME_C)}`;
}
