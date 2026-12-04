import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSystem } from './gen.js';
import { Rng } from './rng.js';

test('system generation is deterministic', () => {
  assert.deepEqual(generateSystem(42), generateSystem(42));
  assert.notDeepEqual(generateSystem(42), generateSystem(43));
});

test('systems have 4-6 worlds and two stations', () => {
  for (let s = 1; s < 50; s++) {
    const sys = generateSystem(s);
    assert.ok(sys.worlds.length >= 4 && sys.worlds.length <= 6);
    assert.equal(sys.stations.length, 2);
    assert.ok(sys.stations[0]!.prices.length > 0);
  }
});

test('rng range stays in bounds', () => {
  const r = new Rng(7);
  for (let i = 0; i < 1000; i++) {
    const n = r.int(1, 3);
    assert.ok(n >= 1 && n <= 3);
  }
});
