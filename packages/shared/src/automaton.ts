/**
 * Cellular automata for the automaton sandbox (and, later, census plots).
 *
 * A grid is w × h cells in a Uint8Array (1 alive, 0 dead), row by row. A rule
 * is either Life-like (birth and survival neighbour counts over the Moore
 * neighbourhood, "B3/S23") or a cell function. Pure: no DOM, no I/O, so the
 * server can settle real censuses with this same file.
 */

import { Rng } from './rng.js';

export interface Grid { w: number; h: number; cells: Uint8Array }
export type Topology = 'torus' | 'bounded';

/** Life-like rule: birth[n] / survive[n] for n = 0..8 live neighbours. */
export interface LifeRule { birth: boolean[]; survive: boolean[] }

/** Neighbours, clockwise from north-west: nw, n, ne, e, se, s, sw, w. */
export interface CellContext { alive: boolean; n: number; x: number; y: number; t: number; nb: readonly number[] }
export type CellFn = (c: CellContext) => boolean;
export type Rule = LifeRule | CellFn;

export const AUTOMATON_MAX_SIDE = 256;

export const makeGrid = (w: number, h: number): Grid => {
  const W = clampSide(w), H = clampSide(h);
  return { w: W, h: H, cells: new Uint8Array(W * H) };
};
const clampSide = (v: number) => Math.max(4, Math.min(AUTOMATON_MAX_SIDE, Math.floor(v) || 4));
export const cloneGrid = (g: Grid): Grid => ({ w: g.w, h: g.h, cells: g.cells.slice() });
export const population = (g: Grid) => g.cells.reduce((a, c) => a + c, 0);

/** Copy a grid into a new size, centred. */
export function resizeGrid(g: Grid, w: number, h: number): Grid {
  const out = makeGrid(w, h);
  const dx = Math.floor((out.w - g.w) / 2), dy = Math.floor((out.h - g.h) / 2);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const X = x + dx, Y = y + dy;
    if (X >= 0 && Y >= 0 && X < out.w && Y < out.h) out.cells[Y * out.w + X] = g.cells[y * g.w + x]!;
  }
  return out;
}

// ── rules ──────────────────────────────────────────────────────────────────

/** "B3/S23", "b36s23", "B3 S23"; null if it isn't one. Digits 0–8. */
export function parseRule(text: string): LifeRule | null {
  const m = /^\s*b([0-8]*)\s*\/?\s*s([0-8]*)\s*$/i.exec(text);
  if (!m) return null;
  const set = (d: string) => Array.from({ length: 9 }, (_, i) => d.includes(String(i)));
  return { birth: set(m[1]!), survive: set(m[2]!) };
}

export const ruleToString = (r: LifeRule) =>
  `B${r.birth.flatMap((on, i) => (on ? [i] : [])).join('')}/S${r.survive.flatMap((on, i) => (on ? [i] : [])).join('')}`;

const isLife = (r: Rule): r is LifeRule => typeof r !== 'function';

// ── stepping ───────────────────────────────────────────────────────────────

const DX = [-1, 0, 1, 1, 1, 0, -1, -1];
const DY = [-1, -1, -1, 0, 1, 1, 1, 0];

/** One generation. `t` is the generation being computed from (for cell functions). */
export function stepGrid(g: Grid, rule: Rule, topology: Topology, t = 0, out = makeGrid(g.w, g.h)): Grid {
  if (isLife(rule)) return stepLife(g, rule, topology, out);
  const { w, h, cells } = g;
  const next = out.cells;
  const torus = topology === 'torus';
  const nb = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let k = 0; k < 8; k++) {
        let X = x + DX[k]!, Y = y + DY[k]!;
        if (torus) { X = (X + w) % w; Y = (Y + h) % h; }
        const v = X < 0 || Y < 0 || X >= w || Y >= h ? 0 : cells[Y * w + X]!;
        nb[k] = v;
        n += v;
      }
      const alive = cells[y * w + x] === 1;
      const on = (rule as CellFn)({ alive, n, x, y, t, nb });
      next[y * w + x] = on ? 1 : 0;
    }
  }
  return out;
}

/** Life-like fast path: a lookup table and precomputed neighbour rows, no per-cell allocation. */
function stepLife(g: Grid, rule: LifeRule, topology: Topology, out: Grid): Grid {
  const { w, h, cells } = g;
  const next = out.cells;
  const torus = topology === 'torus';
  // table[alive * 9 + n] = next state
  const table = new Uint8Array(18);
  for (let n = 0; n < 9; n++) { table[n] = rule.birth[n] ? 1 : 0; table[9 + n] = rule.survive[n] ? 1 : 0; }
  for (let y = 0; y < h; y++) {
    const up = y > 0 ? y - 1 : torus ? h - 1 : -1;
    const dn = y < h - 1 ? y + 1 : torus ? 0 : -1;
    const ro = y * w, ru = up * w, rd = dn * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : torus ? w - 1 : -1;
      const r = x < w - 1 ? x + 1 : torus ? 0 : -1;
      let n = 0;
      if (up >= 0) { n += cells[ru + x]!; if (l >= 0) n += cells[ru + l]!; if (r >= 0) n += cells[ru + r]!; }
      if (dn >= 0) { n += cells[rd + x]!; if (l >= 0) n += cells[rd + l]!; if (r >= 0) n += cells[rd + r]!; }
      if (l >= 0) n += cells[ro + l]!;
      if (r >= 0) n += cells[ro + r]!;
      next[ro + x] = table[cells[ro + x]! * 9 + n]!;
    }
  }
  return out;
}

/** Two independent FNV-1a hashes of the cells, as one key: collisions are vanishingly unlikely. */
export function gridHash(g: Grid): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ g.w ^ (g.h << 16);
  for (let i = 0; i < g.cells.length; i++) {
    const c = g.cells[i]!;
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + (i & 0xff)), 0x5bd1e995) >>> 0;
  }
  return `${a.toString(36)}.${b.toString(36)}`;
}

export interface Cycle {
  /** Generations before the cycle starts (0 if the start is already in it). */
  transient: number;
  /** 1 for a still life (an empty grid counts), 2 for a blinker, … */
  period: number;
  /** Population of generations 0 .. transient + period − 1; the cycle repeats after that. */
  pops: number[];
}

/** Cell-generations findCycle spends at most (keeps a big plot's analysis to well under a second). */
export const CYCLE_BUDGET = 25_000_000;
/** How many generations findCycle will try on a grid of this size. */
export const cycleLimit = (g: Grid, maxGen = 4000) => Math.max(1, Math.min(maxGen, Math.floor(CYCLE_BUDGET / (g.w * g.h))));

/** Run until a generation repeats. null if none within maxGen generations (capped by CYCLE_BUDGET). */
export function findCycle(start: Grid, rule: Rule, topology: Topology, maxGen = 4000): Cycle | null {
  maxGen = cycleLimit(start, maxGen);
  const seen = new Map<string, number>();
  const pops: number[] = [];
  let g = cloneGrid(start), spare = makeGrid(g.w, g.h);
  for (let t = 0; t <= maxGen; t++) {
    const key = gridHash(g);
    const first = seen.get(key);
    if (first !== undefined) return { transient: first, period: t - first, pops };
    seen.set(key, t);
    pops.push(population(g));
    const next = stepGrid(g, rule, topology, t, spare);
    spare = g;
    g = next;
  }
  return null;
}

// ── census ─────────────────────────────────────────────────────────────────

/** Population at generation t, from a found cycle. */
export const populationAt = (c: Cycle, t: number) =>
  t < c.transient ? c.pops[t]! : c.pops[c.transient + ((t - c.transient) % c.period)]!;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * Average live cells per census once the pattern has settled, for censuses at
 * t = offset + k·interval (k ≥ 1, so the starting plot never counts). The
 * censuses that fall in the cycle repeat every period / gcd(period, interval).
 */
export function censusSteady(c: Cycle, interval: number, offset = 0): number {
  const iv = Math.max(1, Math.floor(interval));
  let k = 1;
  while (offset + k * iv < c.transient) k++;
  const n = c.period / gcd(c.period, iv);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += populationAt(c, offset + (k + i) * iv);
  return sum / n;
}

export interface CensusEconomy {
  interval: number;
  offset: number;
  /** CC per live cell counted. */
  payPerCell: number;
  /** CC charged per tick for the plot. */
  rentPerTick: number;
  ticksPerHour: number;
}

export interface CensusReport {
  perCensus: number;
  censusesPerHour: number;
  grossPerHour: number;
  rentPerHour: number;
  netPerHour: number;
}

export function censusReport(c: Cycle, e: CensusEconomy): CensusReport {
  const perCensus = censusSteady(c, e.interval, e.offset);
  const censusesPerHour = e.ticksPerHour / Math.max(1, e.interval);
  const grossPerHour = perCensus * e.payPerCell * censusesPerHour;
  const rentPerHour = e.rentPerTick * e.ticksPerHour;
  return { perCensus, censusesPerHour, grossPerHour, rentPerHour, netPerHour: grossPerHour - rentPerHour };
}

/** Live cells per census at each offset 0 .. period − 1: does the pattern peak on census ticks? */
export const censusResonance = (c: Cycle, interval: number) =>
  Array.from({ length: c.period }, (_, off) => censusSteady(c, interval, off));

/** Settled live cells per census, and per tick, for intervals 1 .. maxInterval. */
export const censusSweep = (c: Cycle, maxInterval: number, offset = 0) =>
  Array.from({ length: maxInterval }, (_, i) => {
    const perCensus = censusSteady(c, i + 1, offset);
    return { interval: i + 1, perCensus, perTick: perCensus / (i + 1) };
  });

// ── patterns ───────────────────────────────────────────────────────────────

/** Random soup: each cell alive with probability density, from a seed. */
export function soup(w: number, h: number, density: number, seed: number): Grid {
  const g = makeGrid(w, h);
  const rng = new Rng(seed);
  for (let i = 0; i < g.cells.length; i++) g.cells[i] = rng.chance(density) ? 1 : 0;
  return g;
}

/** Run-length encoding, the usual text format for Life patterns. Trims to the live cells' bounds. */
export function encodeRle(g: Grid, rule?: LifeRule): string {
  let x0 = g.w, y0 = g.h, x1 = -1, y1 = -1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.cells[y * g.w + x]) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const head = (w: number, h: number) => `x = ${w}, y = ${h}${rule ? `, rule = ${ruleToString(rule)}` : ''}`;
  if (x1 < 0) return `${head(0, 0)}\n!`;
  const runs: string[] = [];
  const push = (n: number, c: string) => { if (n) runs.push(`${n > 1 ? n : ''}${c}`); };
  let blankRows = 0;
  for (let y = y0; y <= y1; y++) {
    let line = '', run = 0, cur = '';
    const row: string[] = [];
    for (let x = x0; x <= x1; x++) {
      const c = g.cells[y * g.w + x] ? 'o' : 'b';
      if (c === cur) run++;
      else { if (run) row.push(`${run > 1 ? run : ''}${cur}`); cur = c; run = 1; }
    }
    if (cur === 'o') row.push(`${run > 1 ? run : ''}o`); // trailing dead cells are implied
    line = row.join('');
    if (!line) { blankRows++; continue; }
    if (runs.length) push(blankRows + 1, '$');
    blankRows = 0;
    runs.push(line);
  }
  // Wrap at 70 characters, never inside a run.
  const body: string[] = [];
  let cur = '';
  for (const tok of (runs.join('') + '!').match(/\d*[bo$!]/g)!) {
    if (cur.length + tok.length > 70) { body.push(cur); cur = ''; }
    cur += tok;
  }
  body.push(cur);
  return `${head(x1 - x0 + 1, y1 - y0 + 1)}\n${body.join('\n')}`;
}

/** Parse RLE ("#" comment lines, optional header). Any char other than b, $, ! counts as alive. */
export function decodeRle(text: string): { grid: Grid; rule: LifeRule | null } | null {
  let w = 0, h = 0, rule: LifeRule | null = null;
  const body: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = /^x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)(?:\s*,\s*rule\s*=\s*(\S+))?/i.exec(line);
    if (head) { w = Number(head[1]); h = Number(head[2]); rule = head[3] ? parseRule(head[3]) : null; continue; }
    body.push(line);
  }
  const src = body.join('');
  if (!src) return null;
  const live: [number, number][] = [];
  let x = 0, y = 0, maxX = 0;
  for (const tok of src.match(/(\d*)([^\d\s])/g) ?? []) {
    const n = Number(tok.slice(0, -1) || 1), c = tok.at(-1)!;
    if (n > 10_000) return null;
    if (c === '!') break;
    if (c === '$') { y += n; x = 0; continue; }
    if (c !== 'b' && c !== '.') for (let i = 0; i < n; i++) live.push([x + i, y]);
    x += n;
    maxX = Math.max(maxX, x);
  }
  const W = Math.max(w, maxX, 1), H = Math.max(h, y + 1, 1);
  if (W > AUTOMATON_MAX_SIDE || H > AUTOMATON_MAX_SIDE) return null;
  const grid = makeGrid(W, H);
  // makeGrid enforces a minimum size; place the pattern at the top left of it.
  for (const [px, py] of live) grid.cells[py * grid.w + px] = 1;
  return { grid, rule };
}

/** Stamp a pattern into a grid, centred (cells off the edge are dropped). */
export function stamp(into: Grid, pattern: Grid): Grid {
  const out = cloneGrid(into);
  const dx = Math.floor((into.w - pattern.w) / 2), dy = Math.floor((into.h - pattern.h) / 2);
  for (let y = 0; y < pattern.h; y++) for (let x = 0; x < pattern.w; x++) {
    if (!pattern.cells[y * pattern.w + x]) continue;
    const X = x + dx, Y = y + dy;
    if (X >= 0 && Y >= 0 && X < out.w && Y < out.h) out.cells[Y * out.w + X] = 1;
  }
  return out;
}

/** A starter library (Conway's Life shapes; under other rules they do other things). */
export const AUTOMATON_PATTERNS: readonly { name: string; rle: string }[] = [
  { name: 'Block (still life)', rle: '2o$2o!' },
  { name: 'Beehive (still life)', rle: 'b2o$o2bo$b2o!' },
  { name: 'Blinker (period 2)', rle: '3o!' },
  { name: 'Toad (period 2)', rle: 'b3o$3o!' },
  { name: 'Beacon (period 2)', rle: '2o$o$3bo$2b2o!' },
  { name: 'Pulsar (period 3)', rle: '2b3o3b3o2b2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2b2$2b3o3b3o2b$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!' },
  { name: 'Pentadecathlon (period 15)', rle: '2bo4bo2b$2ob4ob2o$2bo4bo!' },
  { name: 'Glider', rle: 'bo$2bo$3o!' },
  { name: 'Lightweight spaceship', rle: 'bo2bo$o4b$o3bo$4o!' },
  { name: 'R-pentomino (chaos)', rle: 'b2o$2o$bo!' },
  { name: 'Gosper glider gun', rle: '24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!' },
];
