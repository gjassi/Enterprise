/** Fixed layout of the calendar sky: star places, decoy stars, strings and marginalia. Seeded, so it never changes. */
import { CAL_WHEELS, Rng, hashSeed } from '@enterprise/shared';

export const SKY_W = 1000;
export const SKY_H = 680;

export interface P { x: number; y: number }

const CENTRES: P[] = [{ x: 255, y: 205 }, { x: 735, y: 165 }, { x: 330, y: 500 }, { x: 755, y: 470 }];

/** places[wheel][place] = position. */
export const places: P[][] = CAL_WHEELS.map((w, i) => {
  const rng = new Rng(hashSeed('sky-places', i));
  const c = CENTRES[i]!;
  const rx = 120 + rng.range(0, 45), ry = 95 + rng.range(0, 35), tilt = rng.range(-0.9, 0.9);
  return Array.from({ length: w.size }, (_, k) => {
    const a = (k / w.size) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const r = rng.range(0.55, 1.08);
    const x = Math.cos(a) * rx * r, y = Math.sin(a) * ry * r;
    return { x: c.x + x * Math.cos(tilt) - y * Math.sin(tilt), y: c.y + x * Math.sin(tilt) + y * Math.cos(tilt) };
  });
});

const rng = new Rng(hashSeed('sky-decor'));

/** Background stars: plenty, meaningless. */
export const decoys: (P & { r: number })[] = Array.from({ length: 140 }, () => ({
  x: rng.range(12, SKY_W - 12), y: rng.range(12, SKY_H - 12), r: rng.range(0.6, 2.2),
}));

const all: P[] = [...places.flat(), ...decoys];
const pick = () => all[Math.floor(rng.next() * all.length)]!;

/** Straight strings between any two points. */
export const strings: [P, P][] = [];
for (let i = 0; i < 110; i++) {
  const a = pick(), b = pick();
  if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 420) strings.push([a, b]);
}
/** Each wheel's own loose chain, in place order. */
places.forEach((ps) => ps.forEach((p, k) => strings.push([p, ps[(k + 1) % ps.length]!])));

/** Long bowed strings across the whole sky. */
export const arcs: { a: P; b: P; c: P }[] = Array.from({ length: 14 }, () => {
  const a = pick(), b = pick();
  return { a, b, c: { x: (a.x + b.x) / 2 + rng.range(-220, 220), y: (a.y + b.y) / 2 + rng.range(-180, 180) } };
});

const MARKS = ['⟁', '⍉', '⌾', '⨳', '⧖', '⎇', '♒', '⬡', '⩫', '⦿', '♄', '☍', '⊕', '⋈'];
const WORDS = ['nadir', 'syzygy', 'apse', 'vigil', 'umbra', 'node', 'ascend.', 'precess', 'lacuna', 'occult.', 'meridian', 'epact'];
/** Marginalia: glyphs and half-words scattered like an astronomer's notes. */
export const notes: (P & { text: string; rot: number })[] = Array.from({ length: 34 }, () => ({
  x: rng.range(20, SKY_W - 60), y: rng.range(20, SKY_H - 10), rot: rng.range(-25, 25),
  text: rng.chance(0.6) ? rng.pick(MARKS) + (rng.chance(0.4) ? rng.pick(MARKS) : '') : `${rng.pick(WORDS)} ${rng.int(2, 97)}`,
}));
