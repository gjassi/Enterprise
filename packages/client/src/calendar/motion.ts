/**
 * The moving sky. React draws the elements once; this engine owns their
 * positions and writes them straight to the SVG each frame, so nothing
 * re-renders while the sky sways. Two levels of motion: each cluster drifts,
 * breathes and turns about its centre, and each node wobbles and springs away
 * from the cursor. Strings, arcs and threads are drawn from the nodes'
 * live positions, so they stay pinned to what they hang from.
 */
import { CENTRES, N_NODES, N_STARS, SKY_H, SKY_W, arcs, homes, nodeCluster, notes, strings, sway, tethers, wobble } from './sky';

/**
 * The cursor parts the sky like a hand through water: the named stars within
 * PUSH_R are shoved aside, slowly, and the shove ripples out along the strings.
 * Background stars barely notice. Negative strength pulls.
 */
const PUSH_R = 120, PUSH_STAR = 26, PUSH_DECOY = 4;
/** How quickly the sky notices where the cursor went (per 60 Hz step), and how quickly it lets go. */
const FOLLOW = 0.045, PRESENCE = 0.03;
/** How much of its neighbours' displacement a node takes on through its strings (named stars, background stars). */
const RIPPLE_STAR = 0.45, RIPPLE_DECOY = 0.15;
/** How far a whole cluster leans away from a cursor nearby. */
const LEAN = 7, LEAN_R = 420;
/** Springs: stiffness and damping per 60 Hz step. Seats glide on the first, the cursor's shove on the second, clusters lean on the third. */
const K = 0.09, DAMP = 0.78;
const K_PUSH = 0.028, DAMP_PUSH = 0.86;
const K_LEAN = 0.02, DAMP_LEAN = 0.88;
/** Reticle spin in degrees per 60 Hz step (one turn in 9 s idle, 2.5 s over a star), and the spring that winds it between them. */
const SPIN_IDLE = 360 / (9 * 60), SPIN_OVER = 360 / (2.5 * 60), SPIN_K = 0.012, SPIN_DAMP = 0.9;
/** Ambient sway runs a little slower than real time. */
const PACE = 0.78;
const MIN_ZOOM = 0.7, MAX_ZOOM = 5;

export interface View { s: number; x: number; y: number }

export interface SkyEls {
  view: SVGGElement | null;
  nodes: (SVGGraphicsElement | null)[];
  /** Decoys are circles (cx/cy); wheel stars are groups (transform). */
  strings: (SVGLineElement | null)[];
  arcs: (SVGPathElement | null)[];
  notes: (SVGTextElement | null)[];
  thread: SVGPathElement | null;
  picks: (SVGLineElement | null)[];
  tethers: (SVGLineElement | null)[];
  /** The map's own cursor and its spinning part. Outside the view: they don't zoom. */
  cursor: SVGGElement | null;
  spin: SVGGElement | null;
}

const f = (v: number) => v.toFixed(2);

export class SkyMotion {
  readonly els: SkyEls = { view: null, nodes: [], strings: [], arcs: [], notes: [], thread: null, picks: [], tethers: [], cursor: null, spin: null };
  /** Nodes the thread runs through, and the operator's picks (null = loose). */
  thread: number[] = [];
  picks: (number | null)[] = [];
  /** Cursor in sky coordinates (drives the push) and in SVG coordinates (draws the reticle). */
  cursor: { x: number; y: number } | null = null;
  pointer: { x: number; y: number } | null = null;
  /** Whether the cursor is over a named star: the reticle spins up. */
  over = false;
  /** Reticle spin: angle (degrees), speed (degrees per step) and the speed's own velocity, so it winds up and overshoots a touch. */
  private spin = { a: 0, v: SPIN_IDLE, dv: 0 };
  /** Ambient motion runs only while the window is focused. */
  active = true;
  reduced = false;

  private home = new Float32Array(N_NODES * 2);
  private cur = new Float32Array(N_NODES * 2);
  private vel = new Float32Array(N_NODES * 2);
  /** Rendered positions, read by the strings and by the cursor push. */
  readonly pos = new Float32Array(N_NODES * 2);
  /** The cursor's shove on each node, its velocity, and where each node rests before the shove. */
  private disp = new Float32Array(N_NODES * 2);
  private dvel = new Float32Array(N_NODES * 2);
  private rest = new Float32Array(N_NODES * 2);
  /** Strung neighbours of each node, for the ripple. */
  private neighbours: number[][] = Array.from({ length: N_NODES }, () => []);
  /** Where the sky thinks the cursor is (it lags), and how present it is (fades in and out). */
  private felt = { x: 0, y: 0, on: 0 };
  private lean = CENTRES.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
  private clusterXf = CENTRES.map(() => ({ dx: 0, dy: 0, cos: 1, sin: 0, s: 1 }));
  private t = 0;
  view: View = { s: 1, x: 0, y: 0 };
  private viewTarget: View = { s: 1, x: 0, y: 0 };
  private raf = 0;
  private last = 0;

  constructor(day: number) {
    homes(day, this.home);
    this.cur.set(this.home);
    this.pos.set(this.home);
    this.rest.set(this.home);
    for (const [a, b] of strings) { this.neighbours[a]!.push(b); this.neighbours[b]!.push(a); }
  }

  /** Seats change with the day; stars glide to their new places. */
  setDay(day: number) {
    homes(day, this.home);
    if (this.reduced) this.cur.set(this.home);
    this.kick();
  }

  /** Zoom by a factor about a point in SVG coordinates. */
  zoomAt(factor: number, qx: number, qy: number) {
    const v = this.viewTarget, s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.s * factor));
    const wx = (qx - v.x) / v.s, wy = (qy - v.y) / v.s;
    this.viewTarget = this.clampView({ s, x: qx - wx * s, y: qy - wy * s });
    this.kick();
  }

  panBy(dx: number, dy: number) {
    const v = this.viewTarget;
    this.viewTarget = this.clampView({ s: v.s, x: v.x + dx, y: v.y + dy });
    this.view = { ...this.view, x: this.viewTarget.x, y: this.viewTarget.y };
    this.kick();
  }

  resetView() { this.viewTarget = { s: 1, x: 0, y: 0 }; this.kick(); }

  /** SVG point to sky point, through the current view. */
  toSky(qx: number, qy: number) { const v = this.view; return { x: (qx - v.x) / v.s, y: (qy - v.y) / v.s }; }

  private clampView(v: View): View {
    // Keep at least a third of the sky on screen.
    const w = SKY_W * v.s, h = SKY_H * v.s;
    return { s: v.s, x: Math.min(SKY_W * 0.67, Math.max(SKY_W * 0.33 - w, v.x)), y: Math.min(SKY_H * 0.67, Math.max(SKY_H * 0.33 - h, v.y)) };
  }

  /** Start the loop if it is not running. */
  kick() {
    if (this.raf || typeof document === 'undefined' || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  private frame = (now: number) => {
    this.raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const ambient = this.active && !this.reduced;
    if (ambient) this.t += dt * PACE;
    let moving = false;
    for (let i = 0, n = Math.max(1, Math.round(dt * 60)); i < n; i++) moving = this.step() || moving;
    this.place();
    this.paint();
    if (ambient || moving || (this.pointer && !this.reduced)) this.raf = requestAnimationFrame(this.frame);
  };

  /** One 60 Hz spring step. Returns whether anything is still moving. */
  private step(): boolean {
    let moving = false;
    const c = this.cursor, fe = this.felt;

    // The reticle winds up or down rather than jumping speed; its angle only ever accumulates.
    if (!this.reduced) {
      const sp = this.spin, target = this.over ? SPIN_OVER : SPIN_IDLE;
      sp.dv = (sp.dv + (target - sp.v) * SPIN_K) * SPIN_DAMP;
      sp.v += sp.dv;
      sp.a = (sp.a + sp.v) % 360;
    }

    // The sky feels the cursor late: it trails behind and fades in and out.
    const want = c && !this.reduced ? 1 : 0;
    if (c) {
      if (fe.on < 0.01) { fe.x = c.x; fe.y = c.y; }
      fe.x += (c.x - fe.x) * FOLLOW; fe.y += (c.y - fe.y) * FOLLOW;
    }
    fe.on += (want - fe.on) * PRESENCE;
    if (Math.abs(want - fe.on) > 0.002) moving = true;
    const on = fe.on > 0.002 ? fe.on : 0;

    // Clusters lean away from a cursor that comes near.
    CENTRES.forEach((ctr, i) => {
      const l = this.lean[i]!;
      let tx = 0, ty = 0;
      if (on) {
        const dx = ctr.x - fe.x, dy = ctr.y - fe.y, d = Math.hypot(dx, dy) || 1;
        const k = Math.max(0, 1 - d / LEAN_R) * LEAN * on;
        tx = (dx / d) * k; ty = (dy / d) * k;
      }
      l.vx = (l.vx + (tx - l.x) * K_LEAN) * DAMP_LEAN; l.vy = (l.vy + (ty - l.y) * K_LEAN) * DAMP_LEAN;
      l.x += l.vx; l.y += l.vy;
      if (Math.abs(l.vx) + Math.abs(l.vy) > 0.005) moving = true;
    });

    for (let n = 0; n < N_NODES; n++) {
      const ix = n * 2, iy = ix + 1;

      // Seats: stars glide to where the day puts them.
      const vx = (this.vel[ix]! + (this.home[ix]! - this.cur[ix]!) * K) * DAMP, vy = (this.vel[iy]! + (this.home[iy]! - this.cur[iy]!) * K) * DAMP;
      this.vel[ix] = vx; this.vel[iy] = vy;
      this.cur[ix] += vx; this.cur[iy] += vy;
      if (Math.abs(vx) + Math.abs(vy) > 0.005) moving = true;

      // The shove: away from where the sky feels the cursor, plus a share of what the strung neighbours feel.
      let tx = 0, ty = 0;
      if (on) {
        const dx = this.rest[ix]! - fe.x, dy = this.rest[iy]! - fe.y, d = Math.hypot(dx, dy);
        if (d < PUSH_R) {
          const fall = (1 - d / PUSH_R) ** 2;
          let k: number;
          if (n < N_STARS) {
            // Wheel stars ease off right under the pointer, so the one you reach for stays put.
            const near = Math.min(1, Math.max(0, (d - 12) / 30));
            k = fall * PUSH_STAR * near * near * (3 - 2 * near);
          } else k = fall * PUSH_DECOY;
          // Dead centre has no direction; pick one per node.
          const ux = d > 0.5 ? dx / d : Math.cos(n), uy = d > 0.5 ? dy / d : Math.sin(n);
          tx = ux * k * on; ty = uy * k * on;
        }
      }
      const nb = this.neighbours[n]!;
      if (nb.length) {
        let sx = 0, sy = 0;
        for (const m of nb) { sx += this.disp[m * 2]!; sy += this.disp[m * 2 + 1]!; }
        const rip = n < N_STARS ? RIPPLE_STAR : RIPPLE_DECOY;
        tx += (sx / nb.length) * rip; ty += (sy / nb.length) * rip;
      }
      const ux = (this.dvel[ix]! + (tx - this.disp[ix]!) * K_PUSH) * DAMP_PUSH, uy = (this.dvel[iy]! + (ty - this.disp[iy]!) * K_PUSH) * DAMP_PUSH;
      this.dvel[ix] = ux; this.dvel[iy] = uy;
      this.disp[ix] += ux; this.disp[iy] += uy;
      if (Math.abs(ux) + Math.abs(uy) > 0.005) moving = true;
    }

    // The view eases toward where the wheel sent it.
    const v = this.view, g = this.viewTarget;
    if (Math.abs(g.s - v.s) > 0.0005 || Math.abs(g.x - v.x) > 0.05 || Math.abs(g.y - v.y) > 0.05) {
      const e = this.reduced ? 1 : 0.22;
      this.view = { s: v.s + (g.s - v.s) * e, x: v.x + (g.x - v.x) * e, y: v.y + (g.y - v.y) * e };
      moving = true;
    } else this.view = g;
    return moving;
  }

  /** Apply cluster sway and node wobble to get rendered positions. */
  private place() {
    const t = this.t, amb = this.reduced ? 0 : 1;
    CENTRES.forEach((_, i) => {
      const s = sway[i]!, l = this.lean[i]!, a = s.turn * Math.sin(t * s.wt + s.pt) * amb;
      this.clusterXf[i] = {
        dx: s.amp * Math.sin(t * s.wx + s.px) * amb + l.x, dy: s.amp * Math.cos(t * s.wy + s.py) * amb + l.y,
        cos: Math.cos(a), sin: Math.sin(a), s: 1 + s.breathe * Math.sin(t * s.wb + s.pb) * amb,
      };
    });
    for (let n = 0; n < N_NODES; n++) {
      const ix = n * 2, iy = ix + 1, w = wobble[n]!;
      let x = this.cur[ix]!, y = this.cur[iy]!;
      const ci = nodeCluster[n]!;
      if (ci >= 0) [x, y] = this.inCluster(ci, x, y);
      this.rest[ix] = x; this.rest[iy] = y;
      this.pos[ix] = x + this.disp[ix]! + w.amp * Math.sin(t * w.w + w.p) * amb;
      this.pos[iy] = y + this.disp[iy]! + w.amp * Math.cos(t * w.w * 0.8 + w.p) * amb;
    }
  }

  private inCluster(ci: number, x: number, y: number): [number, number] {
    const c = CENTRES[ci]!, k = this.clusterXf[ci]!, rx = (x - c.x) * k.s, ry = (y - c.y) * k.s;
    return [c.x + rx * k.cos - ry * k.sin + k.dx, c.y + rx * k.sin + ry * k.cos + k.dy];
  }

  /** Write current positions to the SVG. Cheap; safe to call after any React render. */
  paint() {
    const p = this.pos, e = this.els;
    if (e.view) e.view.setAttribute('transform', `translate(${f(this.view.x)} ${f(this.view.y)}) scale(${this.view.s.toFixed(4)})`);
    e.nodes.forEach((el, n) => {
      if (!el) return;
      if (el instanceof SVGCircleElement) { el.setAttribute('cx', f(p[n * 2]!)); el.setAttribute('cy', f(p[n * 2 + 1]!)); }
      else el.setAttribute('transform', `translate(${f(p[n * 2]!)} ${f(p[n * 2 + 1]!)})`);
    });
    strings.forEach(([a, b], i) => {
      const el = e.strings[i];
      if (!el) return;
      el.setAttribute('x1', f(p[a * 2]!)); el.setAttribute('y1', f(p[a * 2 + 1]!));
      el.setAttribute('x2', f(p[b * 2]!)); el.setAttribute('y2', f(p[b * 2 + 1]!));
    });
    arcs.forEach(({ a, b, bend }, i) => {
      const ax = p[a * 2]!, ay = p[a * 2 + 1]!, bx = p[b * 2]!, by = p[b * 2 + 1]!;
      e.arcs[i]?.setAttribute('d', `M${f(ax)} ${f(ay)} Q${f((ax + bx) / 2 + bend.x)} ${f((ay + by) / 2 + bend.y)} ${f(bx)} ${f(by)}`);
    });
    notes.forEach((nt, i) => {
      const el = e.notes[i];
      if (!el) return;
      const [x, y] = nt.cluster >= 0 ? this.inCluster(nt.cluster, nt.x, nt.y) : [nt.x, nt.y];
      el.setAttribute('transform', `translate(${f(x - nt.x)} ${f(y - nt.y)}) rotate(${f(nt.rot)} ${f(nt.x)} ${f(nt.y)})`);
    });
    tethers.forEach(({ node, to }, i) => {
      const el = e.tethers[i];
      if (!el) return;
      el.setAttribute('x1', f(p[node * 2]!)); el.setAttribute('y1', f(p[node * 2 + 1]!));
      el.setAttribute('x2', f(to.x)); el.setAttribute('y2', f(to.y));
    });
    if (e.cursor) {
      if (this.pointer) e.cursor.setAttribute('transform', `translate(${f(this.pointer.x)} ${f(this.pointer.y)})`);
      e.cursor.style.display = this.pointer ? '' : 'none';
    }
    e.spin?.setAttribute('transform', `rotate(${f(this.spin.a)})`);
    if (e.thread && this.thread.length) {
      e.thread.setAttribute('d', `M${this.thread.map((n) => `${f(p[n * 2]!)} ${f(p[n * 2 + 1]!)}`).join(' L')} Z`);
    }
    this.picks.forEach((a, i) => {
      const el = e.picks[i], b = this.picks[(i + 1) % this.picks.length];
      if (!el || a == null || b == null) return;
      el.setAttribute('x1', f(p[a * 2]!)); el.setAttribute('y1', f(p[a * 2 + 1]!));
      el.setAttribute('x2', f(p[b * 2]!)); el.setAttribute('y2', f(p[b * 2 + 1]!));
    });
  }
}
