import { test } from 'node:test';
import assert from 'node:assert/strict';
import { band, effects, impact, overall, quote, readParts, tripWear } from './ships.js';

test('readParts fills missing parts as new and clamps bad values', () => {
  const p = readParts({ engines: { c: 140, max: 90 }, hold: { c: -5, max: 100 }, junk: { c: 1 } }, 'hauler');
  assert.deepEqual(Object.keys(p), ['hull', 'engines', 'reactor', 'hold', 'nav']);
  assert.deepEqual(p.hull, { c: 100, max: 100 });
  assert.deepEqual(p.engines, { c: 90, max: 90 }, 'condition never exceeds max');
  assert.equal(p.hold.c, 0);
  assert.deepEqual(readParts(null, 'probe'), {});
});

test('overall is weighted, and one bad part caps it below the worn band', () => {
  const fresh = readParts({}, 'hauler');
  assert.equal(overall(fresh), 100);
  // Hull weighs 3 of 9.5: dropping it to 40 costs more than dropping the hold to 40.
  assert.ok(overall({ ...fresh, hull: { c: 40, max: 100 } }) < overall({ ...fresh, hold: { c: 40, max: 100 } }));
  assert.equal(overall({ ...fresh, nav: { c: 10, max: 100 } }), 39);
  assert.equal(band(39), 'poor');
  assert.equal(band(0), 'failed');
});

test('effects start below 70% and grow toward 0%', () => {
  const p = readParts({}, 'hauler');
  assert.deepEqual(effects(p), { time: 1, fuel: 1, capacity: 1, grounded: [] });
  const worn = effects({ ...p, engines: { c: 35, max: 100 }, reactor: { c: 0, max: 100 }, hold: { c: 0, max: 100 } });
  assert.equal(worn.time, 1.3);
  assert.equal(worn.fuel, 1.8);
  assert.equal(worn.capacity, 0.5);
  assert.deepEqual(worn.grounded, ['reactor'], 'a broken hold does not ground the ship');
  assert.equal(impact('engines', 35), 'legs +30%');
  assert.equal(impact('hull', 50), null);
  assert.equal(impact('hull', 0), 'grounded');
});

test('trip wear is deterministic, scales with distance, and never goes below 0', () => {
  const p = readParts({}, 'hauler');
  const a = tripWear(p, { au: 4, units: 150, seed: 7 });
  assert.deepEqual(a, tripWear(p, { au: 4, units: 150, seed: 7 }));
  const far = tripWear(p, { au: 12, units: 150, seed: 7 });
  assert.ok(far.engines!.c < a.engines!.c);
  assert.ok(a.hold!.c < 100);
  assert.equal(tripWear({ hull: { c: 0.2, max: 100 } }, { au: 50, units: 0, seed: 1 }).hull!.c, 0);
});

test('repair is partial and lowers max; restore returns to max; replace resets', () => {
  const r = quote('repair', 'engines', { c: 40, max: 100 });
  assert.ok(!('refused' in r));
  if ('refused' in r) return;
  assert.deepEqual(r.after, { c: 76, max: 97 });
  const s = quote('restore', 'engines', { c: 40, max: 97 });
  assert.ok(!('refused' in s) && s.after.c === 97 && s.after.max === 97);
  assert.ok(!('refused' in s) && s.cost > r.cost && s.minutes > r.minutes, 'restore costs more and takes longer');
  const x = quote('replace', 'engines', { c: 97, max: 97 });
  assert.ok(!('refused' in x) && x.after.c === 100 && x.after.max === 100);
  assert.ok('refused' in quote('repair', 'engines', { c: 97, max: 97 }), 'nothing to repair below max');
  assert.ok('refused' in quote('replace', 'hull', { c: 100, max: 100 }), 'already new');
  // Repeated repairs never push max below the floor.
  assert.equal((quote('repair', 'hull', { c: 10, max: 41 }) as { after: { max: number } }).after.max, 40);
});
