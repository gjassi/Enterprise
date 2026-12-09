import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOMATON_PATTERNS, censusReport, censusResonance, censusSteady, censusSweep, decodeRle, encodeRle, findCycle, makeGrid,
  parseRule, population, populationAt, ruleToString, soup, stamp, stepGrid, type Cycle, type Grid,
} from './automaton.js';

const LIFE = parseRule('B3/S23')!;
const pattern = (name: string, size = 24): Grid => {
  const p = AUTOMATON_PATTERNS.find((x) => x.name.startsWith(name))!;
  return stamp(makeGrid(size, size), decodeRle(p.rle)!.grid);
};

test('rules parse and print', () => {
  assert.equal(ruleToString(LIFE), 'B3/S23');
  assert.equal(ruleToString(parseRule('b36s23')!), 'B36/S23');
  assert.equal(ruleToString(parseRule(' B/S ')!), 'B/S');
  assert.equal(parseRule('B9/S23'), null);
  assert.equal(parseRule('Life'), null);
});

test('known periods under Life', () => {
  for (const [name, period] of [['Block', 1], ['Beehive', 1], ['Blinker', 2], ['Toad', 2], ['Beacon', 2], ['Pulsar', 3], ['Pentadecathlon', 15]] as const) {
    const c = findCycle(pattern(name), LIFE, 'bounded')!;
    assert.equal(c.transient, 0, name);
    assert.equal(c.period, period, name);
  }
});

test('a glider on a torus comes back after 4 × side generations', () => {
  const c = findCycle(pattern('Glider', 12), LIFE, 'torus')!;
  assert.equal(c.period, 48);
  assert.equal(c.transient, 0);
  // Bounded, it crashes into the edge and becomes a block: a transient, then a still life.
  const b = findCycle(pattern('Glider', 12), LIFE, 'bounded')!;
  assert.ok(b.transient > 0);
  assert.equal(b.period, 1);
});

test('an empty grid is a still life, and a cycle can be missed within the limit', () => {
  assert.deepEqual(findCycle(makeGrid(8, 8), LIFE, 'torus'), { transient: 0, period: 1, pops: [0] });
  assert.equal(findCycle(pattern('Glider', 40), LIFE, 'torus', 50), null);
});

test('cell functions see their neighbourhood and the time', () => {
  // A rule that copies the cell to the west: everything drifts east by one each step.
  const g = makeGrid(6, 4);
  g.cells[1 * 6 + 2] = 1;
  const next = stepGrid(g, ({ nb }) => nb[7] === 1, 'torus');
  assert.equal(next.cells[1 * 6 + 3], 1);
  assert.equal(population(next), 1);
  // And t: everything lights on generation 5 only.
  assert.equal(population(stepGrid(g, ({ t }) => t === 5, 'torus', 5)), 24);
});

test('RLE round trip for every library pattern', () => {
  for (const p of AUTOMATON_PATTERNS) {
    const a = decodeRle(p.rle)!.grid;
    const b = decodeRle(encodeRle(a, LIFE))!;
    assert.equal(ruleToString(b.rule!), 'B3/S23', p.name);
    assert.equal(population(b.grid), population(a), p.name);
    assert.equal(encodeRle(b.grid), encodeRle(a), p.name);
  }
  assert.match(encodeRle(makeGrid(5, 5)), /x = 0, y = 0\n!/);
  assert.equal(decodeRle('#C nothing'), null);
});

test('census arithmetic', () => {
  // Transient 2, then a period-3 cycle of 10, 20, 60.
  const c: Cycle = { transient: 2, period: 3, pops: [100, 5, 10, 20, 60] };
  assert.deepEqual([2, 3, 4, 5, 6, 7].map((t) => populationAt(c, t)), [10, 20, 60, 10, 20, 60]);
  assert.equal(censusSteady(c, 3, 0), 20); // t = 3, 6, 9 … all land on 20
  assert.equal(censusSteady(c, 3, 2), 10); // t = 5, 8 … → 10
  assert.equal(censusSteady(c, 1), 30); // every tick averages the cycle
  assert.equal(censusSteady(c, 2), 30); // gcd 1: still every phase
  assert.deepEqual(censusResonance(c, 3), [20, 60, 10]);
  assert.equal(censusSweep(c, 6)[5]!.perTick, 20 / 6);
  const r = censusReport(c, { interval: 3, offset: 1, payPerCell: 0.5, rentPerTick: 2, ticksPerHour: 60 });
  assert.equal(r.perCensus, 60);
  assert.equal(r.censusesPerHour, 20);
  assert.equal(r.grossPerHour, 600);
  assert.equal(r.netPerHour, 600 - 120);
});

test('soups are seeded', () => {
  assert.deepEqual(soup(16, 16, 0.3, 42).cells, soup(16, 16, 0.3, 42).cells);
  assert.notDeepEqual(soup(16, 16, 0.3, 42).cells, soup(16, 16, 0.3, 43).cells);
  const p = population(soup(64, 64, 0.25, 7));
  assert.ok(p > 800 && p < 1250);
});

test('the Life fast path matches the general stepper', () => {
  for (const ruleText of ['B3/S23', 'B36/S125', 'B0/S8', 'B/S012345678']) {
    const r = parseRule(ruleText)!;
    const asFn = ({ alive, n }: { alive: boolean; n: number }) => (alive ? r.survive[n]! : r.birth[n]!);
    for (const topology of ['torus', 'bounded'] as const) {
      let a = soup(13, 9, 0.4, 5), b = soup(13, 9, 0.4, 5);
      for (let i = 0; i < 6; i++) { a = stepGrid(a, r, topology); b = stepGrid(b, asFn, topology); }
      assert.deepEqual(a.cells, b.cells, `${ruleText} ${topology}`);
    }
  }
});
