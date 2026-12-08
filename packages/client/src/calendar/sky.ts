/**
 * Fixed layout of the calendar sky. Everything that moves is a node: first the
 * wheel stars (wheel by wheel, star by star), then the decoys. Strings and arcs
 * name the nodes they hang from, so they follow them wherever they go. Seeded,
 * so every operator sees the same sky.
 */
import { CAL_WHEELS, Rng, hashSeed, starPlace } from '@enterprise/shared';

export const SKY_W = 1000;
export const SKY_H = 680;

export interface P { x: number; y: number }

export const CENTRES: readonly P[] = [{ x: 255, y: 205 }, { x: 735, y: 165 }, { x: 330, y: 500 }, { x: 755, y: 470 }];

/** places[wheel][place] = a seat a star can sit in. */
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

/** Node index of star k on wheel w is STAR_BASE[w] + k. */
export const STAR_BASE: number[] = CAL_WHEELS.map((_, i) => CAL_WHEELS.slice(0, i).reduce((n, w) => n + w.size, 0));
export const N_STARS = CAL_WHEELS.reduce((n, w) => n + w.size, 0);
export const starNode = (w: number, k: number) => STAR_BASE[w]! + k;

const rng = new Rng(hashSeed('sky-decor'));

/** The cluster a loose point belongs to, or -1 if it floats free. */
function nearestCluster(p: P, reach: number): number {
  let best = -1, bd = reach;
  CENTRES.forEach((c, i) => { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = i; } });
  return best;
}

/** Background stars: plenty, meaningless. */
export const decoys: (P & { r: number })[] = Array.from({ length: 140 }, () => ({
  x: rng.range(12, SKY_W - 12), y: rng.range(12, SKY_H - 12), r: rng.range(0.6, 2.2),
}));

export const N_NODES = N_STARS + decoys.length;

/** Where every node rests on a given day (wheel stars take their seats for that day). */
export function homes(day: number, out = new Float32Array(N_NODES * 2)): Float32Array {
  CAL_WHEELS.forEach((w, wi) => {
    for (let k = 0; k < w.size; k++) {
      const p = places[wi]![starPlace(wi, k, day)]!, n = starNode(wi, k);
      out[n * 2] = p.x; out[n * 2 + 1] = p.y;
    }
  });
  decoys.forEach((d, i) => { out[(N_STARS + i) * 2] = d.x; out[(N_STARS + i) * 2 + 1] = d.y; });
  return out;
}

/** Which cluster drags each node along. */
export const nodeCluster: number[] = [
  ...CAL_WHEELS.flatMap((w, wi) => Array.from({ length: w.size }, () => wi)),
  ...decoys.map((d) => nearestCluster(d, 230)),
];

const start = homes(0);
const at = (n: number): P => ({ x: start[n * 2]!, y: start[n * 2 + 1]! });
const pickNode = () => Math.floor(rng.next() * N_NODES);

/** Straight strings between two nodes. */
export const strings: [number, number][] = [];
for (let i = 0; i < 110; i++) {
  const a = pickNode(), b = pickNode(), pa = at(a), pb = at(b);
  if (a !== b && Math.hypot(pa.x - pb.x, pa.y - pb.y) < 420) strings.push([a, b]);
}
/** Each wheel's own loose chain, in an order of its own. */
CAL_WHEELS.forEach((w, wi) => {
  const order = Array.from({ length: w.size }, (_, k) => k);
  for (let j = order.length - 1; j > 0; j--) {
    const r = Math.floor(rng.next() * (j + 1));
    [order[j], order[r]] = [order[r]!, order[j]!];
  }
  order.forEach((k, j) => strings.push([starNode(wi, k), starNode(wi, order[(j + 1) % order.length]!)]));
});

/** Long bowed strings across the whole sky: two nodes and a bend from their midpoint. */
export const arcs: { a: number; b: number; bend: P }[] = Array.from({ length: 14 }, () => ({
  a: pickNode(), b: pickNode(), bend: { x: rng.range(-220, 220), y: rng.range(-180, 180) },
}));

const MARKS = ['⟁', '⍉', '⌾', '⨳', '⧖', '⎇', '♒', '⬡', '⩫', '⦿', '♄', '☍', '⊕', '⋈'];
const WORDS = ['nadir', 'syzygy', 'apse', 'vigil', 'umbra', 'node', 'ascend.', 'precess', 'lacuna', 'occult.', 'meridian', 'epact'];
/** Marginalia: glyphs and half-words scattered like an astronomer's notes. */
export const notes: (P & { text: string; rot: number; cluster: number })[] = Array.from({ length: 34 }, () => {
  const p = { x: rng.range(20, SKY_W - 60), y: rng.range(20, SKY_H - 10) };
  return {
    ...p, rot: rng.range(-25, 25), cluster: nearestCluster(p, 260),
    text: rng.chance(0.6) ? rng.pick(MARKS) + (rng.chance(0.4) ? rng.pick(MARKS) : '') : `${rng.pick(WORDS)} ${rng.int(2, 97)}`,
  };
});

/** How each cluster sways: seeded, so the sky moves the same way for everyone. */
export const sway = CENTRES.map((_, i) => {
  const r = new Rng(hashSeed('sky-sway', i));
  return {
    amp: r.range(5, 10), wx: r.range(0.15, 0.3), wy: r.range(0.12, 0.26), px: r.range(0, 6.3), py: r.range(0, 6.3),
    breathe: r.range(0.01, 0.022), wb: r.range(0.35, 0.6), pb: r.range(0, 6.3),
    turn: r.range(0.008, 0.02), wt: r.range(0.08, 0.18), pt: r.range(0, 6.3),
  };
});

/** Each node's own small wobble. */
export const wobble = Array.from({ length: N_NODES }, (_, n) => {
  const r = new Rng(hashSeed('sky-wobble', n));
  return { amp: r.range(0.6, 2.2), w: r.range(0.3, 0.9), p: r.range(0, 6.3) };
});

/**
 * The sky past the map's edges, so zooming out finds more of it instead of
 * empty space. It is distant: drawn once and never moved, except the tethers,
 * which run from a node on the map out to a far star and follow the node.
 */
const farRng = new Rng(hashSeed('sky-far'));
const FAR = { x0: -1400, x1: SKY_W + 1400, y0: -1000, y1: SKY_H + 1000 };
/** Distance from a point to the map's rectangle (0 inside it). */
const outside = (p: P) => Math.hypot(Math.max(0, -p.x, p.x - SKY_W), Math.max(0, -p.y, p.y - SKY_H));

export const farStars: (P & { r: number })[] = [];
while (farStars.length < 700) {
  const p = { x: farRng.range(FAR.x0, FAR.x1), y: farRng.range(FAR.y0, FAR.y1) };
  const d = outside(p);
  // Thins out the further it gets from the map.
  if (d > 6 && farRng.chance(1 / (1 + d / 600))) farStars.push({ ...p, r: farRng.range(0.5, 1.9) });
}

export const farStrings: [P, P][] = [];
for (let tries = 0; farStrings.length < 130 && tries < 5000; tries++) {
  const a = farRng.pick(farStars), b = farRng.pick(farStars);
  if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 320) farStrings.push([a, b]);
}

export const farArcs: { a: P; b: P; c: P }[] = Array.from({ length: 10 }, () => {
  const a = farRng.pick(farStars), b = farRng.pick(farStars);
  return { a, b, c: { x: (a.x + b.x) / 2 + farRng.range(-300, 300), y: (a.y + b.y) / 2 + farRng.range(-250, 250) } };
});

export const farNotes: (P & { text: string; rot: number })[] = [];
while (farNotes.length < 40) {
  const p = { x: farRng.range(FAR.x0, FAR.x1), y: farRng.range(FAR.y0, FAR.y1) };
  if (outside(p) < 20) continue;
  farNotes.push({
    ...p, rot: farRng.range(-25, 25),
    text: farRng.chance(0.6) ? farRng.pick(MARKS) + (farRng.chance(0.4) ? farRng.pick(MARKS) : '') : `${farRng.pick(WORDS)} ${farRng.int(2, 97)}`,
  });
}

/** Strings from a node on the map out to a far star. */
export const tethers: { node: number; to: P }[] = [];
for (let tries = 0; tethers.length < 26 && tries < 5000; tries++) {
  const node = Math.floor(farRng.next() * N_NODES), p = at(node), to = farRng.pick(farStars);
  if (Math.hypot(p.x - to.x, p.y - to.y) < 380) tethers.push({ node, to });
}
