import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from './rng.js';
import { NEBULA_PAYTABLE, NEBULA_SYMBOLS, clampEdge, nebulaLines, nebulaOutcome } from './nebula.js';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`);

test('shares sum to 1 and no line pays 1x', () => {
  close(NEBULA_PAYTABLE.reduce((s, l) => s + l.share, 0), 1);
  assert.ok(NEBULA_PAYTABLE.every((l) => Number.isInteger(l.multiplier) && l.multiplier >= 2));
});

test('expected return is exactly 1 - edge at any edge', () => {
  for (const edge of [0, 0.01, 0.05, 0.123, 0.5]) {
    const lines = nebulaLines(edge);
    close(lines.reduce((s, l) => s + l.chance * l.multiplier, 0), 1 - edge);
    const win = lines.reduce((s, l) => s + l.chance, 0);
    assert.ok(win > 0 && win < 1);
  }
});

test('edge is clamped to 0..0.5; junk means fair', () => {
  assert.equal(clampEdge(-1), 0);
  assert.equal(clampEdge(0.9), 0.5);
  assert.equal(clampEdge(Number.NaN), 0);
});

test('outcomes follow u, and losses never line up', () => {
  const lines = nebulaLines(0);
  assert.deepEqual(nebulaOutcome(0, 0, () => 0), { reels: ['nebula', 'nebula', 'nebula'], multiplier: 100 });
  assert.equal(nebulaOutcome(0, lines[0]!.chance, () => 0).reels[0], 'rocket');
  const n = NEBULA_SYMBOLS.length ** 3 - NEBULA_SYMBOLS.length;
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const o = nebulaOutcome(0, 0.999, () => i);
    assert.equal(o.multiplier, 0);
    assert.ok(!(o.reels[0] === o.reels[1] && o.reels[1] === o.reels[2]));
    seen.add(o.reels.join());
  }
  assert.equal(seen.size, n, 'every losing combination is reachable');
});

test('simulated return lands near 1 - edge', () => {
  const rng = new Rng(42);
  const rand = () => rng.next();
  for (const edge of [0, 0.1]) {
    let paid = 0;
    const spins = 400_000;
    for (let i = 0; i < spins; i++) paid += nebulaOutcome(edge, rand(), (k) => Math.floor(rand() * k)).multiplier;
    assert.ok(Math.abs(paid / spins - (1 - edge)) < 0.035, `edge ${edge}: return ${paid / spins}`);
  }
});
