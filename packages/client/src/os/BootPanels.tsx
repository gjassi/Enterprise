/**
 * The boot screen's instrument panels. Each one wakes when its check starts,
 * plays through the check, then keeps idling for as long as the operator
 * stays on the boot screen. Drawn on canvas in the boot colours; with reduced
 * motion each panel draws its settled state once and holds still.
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Rng, hashSeed } from '@enterprise/shared';

/** A caution colour that reads on every boot theme. */
export const AMBER = '#ffa630';

export interface Ink { fg: string; em: string; dim: string; bg: string }
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, ms: number, ink: Ink) => void;

/** Sizes a canvas to its box at device resolution and calls draw every frame with ms since mount. */
export function useCanvasLoop(draw: Draw, settledAt: number) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext('2d')!;
    const css = getComputedStyle(cv);
    const ink: Ink = {
      fg: css.getPropertyValue('--boot-fg').trim() || '#33ff66', em: css.getPropertyValue('--boot-em').trim() || '#e8ffe8',
      dim: css.getPropertyValue('--boot-dim').trim() || '#1c8a3c', bg: css.getPropertyValue('--boot-bg').trim() || '#000',
    };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0;
    const t0 = performance.now();
    const fit = () => {
      // Layout size, not on-screen size: the CRT effect scales the whole screen while it runs.
      const dpr = devicePixelRatio || 1;
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const frame = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h, still ? settledAt + 1000 : now - t0, ink);
      if (!still) raf = requestAnimationFrame(frame);
    };
    const ro = new ResizeObserver(() => { fit(); if (still) frame(performance.now()); });
    ro.observe(cv);
    fit();
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [settledAt]);
  return ref;
}

/** A panel in the bay; `area` names its place in the bay's grid (os.css). */
export function Panel({ title, status, area, children }: { title: string; status: string; area: string; children: ReactNode }) {
  return (
    <section className={`cos-boot-panel area-${area}`}>
      <header><span>{title}</span><span className="dim">{status}</span></header>
      {children}
    </section>
  );
}

export const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
export const fade = (hex: string, a: number) => {
  // Accepts #rgb or #rrggbb; anything else is returned as is.
  const m = hex.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return hex;
  const v = m[1]!.length === 3 ? m[1]!.split('').map((c) => c + c).join('') : m[1]!;
  return `rgba(${parseInt(v.slice(0, 2), 16)}, ${parseInt(v.slice(2, 4), 16)}, ${parseInt(v.slice(4, 6), 16)}, ${a})`;
};

/* ------------------------------------------------------------------------ */
/* Stellar reference clock: stars, each one a sigil (ring, triangle, diamond,
   cross, all mixed up), wander at random for a good while, then one by one
   fall into a chaotic attractor (a Clifford map) whose settings slowly drift,
   so the shape keeps folding into new ones. Where the drift starts comes from
   the day, so each day opens on its own shape. Each star hops from point to
   point along it, gliding between hops. Once locked the attractor shows as a
   faint cloud and every so often each kind of sigil flares in reading order
   (ring, triangle, diamond, cross). */

export const SIGILS = ['ring', 'tri', 'dia', 'cross'] as const;


/** The attractor's four settings at time s: each drifts slowly around a shape known to be rich, from the day's starting point. */
function attractor(s: number, ph: readonly number[]) {
  return {
    a: -1.4 + 0.22 * Math.sin(s * 0.043 + ph[0]!),
    b: 1.6 + 0.18 * Math.sin(s * 0.031 + ph[1]!),
    c: 1.0 + 0.25 * Math.sin(s * 0.027 + ph[2]!),
    d: 0.7 + 0.2 * Math.sin(s * 0.037 + ph[3]!),
  };
}
type Att = ReturnType<typeof attractor>;
/** One step of the Clifford map. */
const stepAtt = (x: number, y: number, k: Att): [number, number] => [
  Math.sin(k.a * y) + k.c * Math.cos(k.a * x),
  Math.sin(k.b * x) + k.d * Math.cos(k.b * y),
];
/**
 * How much of a 60 x 60 grid the shape covers after n steps. Some settings
 * collapse the attractor onto a handful of points (a periodic orbit); this
 * spots that.
 */
function coverage(k: Att, n: number): number {
  const seen = new Uint8Array(3600);
  let x = 0.1, y = 0.1, count = 0;
  for (let i = 0; i < n + 20; i++) {
    [x, y] = stepAtt(x, y, k);
    if (i < 20) continue;
    const cell = Math.min(59, Math.max(0, Math.floor((x / (1 + Math.abs(k.c)) + 1) * 30))) * 60 + Math.min(59, Math.max(0, Math.floor((y / (1 + Math.abs(k.d)) + 1) * 30)));
    if (!seen[cell]) { seen[cell] = 1; count++; }
  }
  return count;
}
/** Below this coverage (of 600 steps) the shape has collapsed; the drift fast-forwards past it. */
const COLLAPSED = 30;

/**
 * Where each setting starts its drift on a given day: every day opens on its
 * own shape, the same for everyone. Starts that open on a collapsed shape are
 * passed over (still seeded, so the day's pick never changes).
 */
function dayPhases(day: number): number[] {
  const r = new Rng(hashSeed('boot-ref-day', day));
  let ph = [0, 1, 2, 3].map(() => r.range(0, Math.PI * 2));
  for (let tries = 0; tries < 40 && coverage(attractor(5, ph), 3000) < 400; tries++) ph = [0, 1, 2, 3].map(() => r.range(0, Math.PI * 2));
  return ph;
}
/** How many points make the faint cloud each frame. */
const CLOUD = 5000;

const STARS = (() => {
  const r = new Rng(hashSeed('boot-ref-attractor'));
  return Array.from({ length: 96 }, () => ({
    kind: Math.floor(r.next() * SIGILS.length),
    seed: [r.range(-1, 1), r.range(-1, 1)] as [number, number],
    /** How long each hop along the attractor takes, in ms. */
    hop: r.range(700, 1600),
    sx: r.next(), sy: r.next(), size: r.range(2.4, 4.2),
    /** Wandering: two layered wobbles per axis, so the path never quite repeats. */
    w: [r.range(0.15, 0.45), r.range(0.6, 1.3), r.range(0.15, 0.45), r.range(0.6, 1.3)], ph: [r.range(0, 7), r.range(0, 7), r.range(0, 7), r.range(0, 7)],
    /** When this star starts heading for the attractor, as a fraction of the check. */
    joins: r.range(0.32, 0.68),
  }));
})();

export function sigil(ctx: CanvasRenderingContext2D, kind: (typeof SIGILS)[number], x: number, y: number, r: number) {
  ctx.beginPath();
  if (kind === 'ring') ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
  else if (kind === 'tri') { ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.9, y + r * 0.6); ctx.lineTo(x - r * 0.9, y + r * 0.6); ctx.closePath(); }
  else if (kind === 'dia') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
  else { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); }
  ctx.stroke();
}

/** What the stellar reference is doing: acquiring, locked, slipping, or slipping for a while. */
export type RefState = 'acq' | 'lock' | 'slip' | 'slip-long';
/** A slip that lasts longer than this counts as a long one. */
const LONG_SLIP_MS = 2500;

export function StellarClockPanel({ dur, day, onState }: { dur: number; day: number; onState?: (s: RefState) => void }) {
  /** Each star's last and next point on the attractor, and which hop it is on. */
  const hops = useRef<{ from: [number, number]; to: [number, number]; n: number }[] | null>(null);
  const phases = useMemo(() => dayPhases(day), [day]);
  /** Seconds of drift skipped to get past collapsed shapes. */
  const skip = useRef(0);
  /** For the readouts: last frame's clock, the smoothed REF offset, and when the last collapse was skipped. */
  const read = useRef({ s: 0, eff: 0, ref: 0, slipAt: -1e9, slipFrom: -1, state: '' as RefState | '' });
  const report = useRef(onState); report.current = onState;

  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const p = ms / dur, s = ms / 1000;
    const locked = p >= 0.95;
    const cloud = ease((p - 0.72) / 0.25);
    // If the drift has wandered into a collapsed shape, race through it.
    let k = attractor(s + skip.current, phases);
    const skipped = skip.current;
    for (let i = 0; i < 8 && coverage(k, 600) < COLLAPSED; i++) { skip.current += 0.25; k = attractor(s + skip.current, phases); }

    // REF: how fast the attractor's settings are moving, as a tiny clock offset. Racing through
    // a collapse speeds the drift up many times over, so REF jumps with it and then settles back.
    const R = read.current, eff = s + skip.current;
    if (skip.current > skipped) R.slipAt = ms;
    const rate = s > R.s ? (eff - R.eff) / (s - R.s) : 1;
    const ahead = attractor(eff + 0.01, phases);
    const velocity = ((ahead.a - k.a) + (ahead.b - k.b) + (ahead.c - k.c) + (ahead.d - k.d)) / 0.01;
    R.ref += (velocity * rate * 1e-4 - R.ref) * 0.08;
    R.s = s; R.eff = eff;
    // The map stays within ±(1 + |c|) by ±(1 + |d|); scale that to fill the panel.
    const sx = (w * 0.46) / (1 + Math.abs(k.c)), sy = (h * 0.44) / (1 + Math.abs(k.d));
    const toPx = ([x, y]: [number, number]) => [w / 2 + x * sx, h / 2 + y * sy] as const;
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, monospace';

    // Stars start on the attractor: run each seed a while so it lands on the shape.
    if (!hops.current) {
      hops.current = STARS.map((st) => {
        let q = st.seed;
        for (let i = 0; i < 60; i++) q = stepAtt(q[0], q[1], k);
        return { from: q, to: stepAtt(q[0], q[1], k), n: 0 };
      });
    }

    // The attractor itself, as a faint cloud of points.
    if (cloud > 0) {
      ctx.fillStyle = fade(ink.fg, 0.22 * cloud);
      let x = 0.1, y = 0.1;
      for (let i = 0; i < CLOUD + 20; i++) {
        [x, y] = stepAtt(x, y, k);
        if (i < 20) continue;
        ctx.fillRect(w / 2 + x * sx, h / 2 + y * sy, 1, 1);
      }
    }

    // Each kind of sigil flares in reading order, one after another, on a slow loop.
    const flare = (kind: number) => (locked ? Math.max(0, Math.sin(((s - kind * 1.1) / 8) * Math.PI * 2)) ** 10 : 0);
    // While calibrating, each kind wakes in reading order.
    const awake = (kind: number) => p >= 0.6 + kind * 0.07;

    STARS.forEach((st, i) => {
      // Hop along the attractor: from one point to the next, gliding between.
      const hp = hops.current![i]!;
      const n = Math.floor(ms / st.hop);
      if (n - hp.n > 50) hp.n = n - 1; // back from a hidden tab: don't replay every missed hop
      while (hp.n < n) { hp.from = hp.to; hp.to = stepAtt(hp.to[0], hp.to[1], k); hp.n++; }
      const t = ease((ms % st.hop) / st.hop / 0.6);
      const [fx, fy] = toPx(hp.from), [tx, ty] = toPx(hp.to);
      const ax = fx + (tx - fx) * t, ay = fy + (ty - fy) * t;

      const wx = st.sx * w + Math.sin(s * st.w[0]! + st.ph[0]!) * 26 + Math.sin(s * st.w[1]! + st.ph[1]!) * 9;
      const wy = st.sy * h + Math.cos(s * st.w[2]! + st.ph[2]!) * 18 + Math.cos(s * st.w[3]! + st.ph[3]!) * 7;
      const j = ease((p - st.joins) / 0.3);
      const x = wx + (ax - wx) * j, y = wy + (ay - wy) * j;

      // A faint streak behind a star mid-hop.
      if (j > 0.5 && t > 0 && t < 1) {
        ctx.strokeStyle = fade(ink.fg, 0.25 * (1 - t) * j);
        ctx.beginPath(); ctx.moveTo(fx + (x - ax), fy + (y - ay)); ctx.lineTo(x, y); ctx.stroke();
      }

      const f = flare(st.kind);
      ctx.lineWidth = 1 + f * 0.6;
      ctx.strokeStyle = f > 0.15 ? ink.em : awake(st.kind) ? fade(ink.fg, 0.85) : fade(ink.dim, 0.9);
      if (f > 0.15) { ctx.shadowColor = ink.fg; ctx.shadowBlur = f * 10; }
      sigil(ctx, SIGILS[st.kind]!, x, y, st.size * (1 + f * 0.5));
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1;
    });

    // Readouts.
    ctx.fillStyle = ink.dim;
    ctx.fillText(`REF ${R.ref >= 0 ? '+' : '−'}${Math.abs(R.ref).toFixed(8)} s`, 8, h - 8);
    // ACQ: the share of stars captured by the attractor. SLIP: just raced through a collapse.
    const joined = STARS.filter((st) => p >= st.joins + 0.3).length / STARS.length;
    const slipping = ms - R.slipAt < 900;
    ctx.fillStyle = slipping ? AMBER : ink.dim;
    ctx.fillText(slipping ? 'SLIP' : locked ? 'LOCK' : `ACQ ${Math.min(99, Math.floor(joined * 100)).toString().padStart(2, '0')}%`, 8, 14);

    // Tell the boot screen, only when the state changes.
    if (slipping) { if (R.slipFrom < 0) R.slipFrom = ms; } else R.slipFrom = -1;
    const state: RefState = slipping ? (ms - R.slipFrom > LONG_SLIP_MS ? 'slip-long' : 'slip') : locked ? 'lock' : 'acq';
    if (state !== R.state) { R.state = state; report.current?.(state); }
  }, dur);

  return <Panel title="STELLAR REFERENCE" status="ref clock · 4" area="clock"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Memory map: a probe tests the banks (more can run, evenly spaced); a few
   bad sectors (random every boot, two on average) flash and get remapped.
   Once fully probed, the probes keep scrubbing forever while other processes
   read and write, and a fast log under the map records both. */

const COLS = 32, ROWS = 12, CELLS = COLS * ROWS;
/** How many probes test the banks, starting evenly spaced; each covers the whole map's pace (one probe fills it over the check). */
const PROBES = 1;
/** Once fully probed, each probe re-checks one cell every SCRUB_MS. */
const SCRUB_MS = 90;
/** Where the map starts in the address space, and how much each cell covers. */
const BASE = 0x7f3a_0000_0000, CELL_SPAN = 0x1000;
const LOG_LINES = 60;

export const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');
export const randHex = (digits: number) => Array.from({ length: digits }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const addr = (cell: number, offset = 0) => `0x${hex(BASE + cell * CELL_SPAN + offset, 12)}`;
/** Local wall time to the millisecond, from a high-resolution clock. */
export function clock(at: number) {
  const d = new Date(at);
  return `${[d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

/** Bad sectors for this boot: each of 8 tries lands with chance 1 in 4 (two on average), at random distinct cells. */
function rollBadSectors(): Set<number> {
  const bad = new Set<number>();
  for (let k = 0; k < 8; k++) if (Math.random() < 0.25) {
    let i: number;
    do i = Math.floor(Math.random() * CELLS); while (bad.has(i));
    bad.add(i);
  }
  return bad;
}

const OPS = [['WR', [64, 128, 256, 512, 4096]], ['RD', [64, 256, 1024, 4096]], ['ALLOC', [4096, 16384, 65536]], ['FREE', [4096, 16384]]] as const;

export function MemoryMapPanel({ dur }: { dur: number }) {
  const logRef = useRef<HTMLDivElement>(null);
  const st = useRef<{
    bad: Set<number>; probes: { id: string; start: number; next: number }[];
    writes: { i: number; at: number }[]; nextWrite: number; clients: string[];
    /** performance.now() at mount, and when the map was fully probed (null until then). */
    t0: number; probedAt: number | null;
  } | null>(null);
  if (!st.current) {
    st.current = {
      bad: rollBadSectors(),
      probes: Array.from({ length: PROBES }, (_, k) => ({ id: randHex(6), start: Math.round((k * CELLS) / PROBES), next: 0 })),
      writes: [], nextWrite: 0, clients: [], t0: performance.now(), probedAt: null,
    };
  }

  /** Lines gathered during a frame, written in time order at its end; the box keeps the last LOG_LINES. */
  const pending: { at: number; text: string; cls: string }[] = [];
  const log = (at: number, text: string, cls: string) => { pending.push({ at, text, cls }); };
  const flush = () => {
    const box = logRef.current, S = st.current!;
    if (!box || S.probedAt === null || !pending.length) { pending.length = 0; return; }
    pending.sort((a, b) => a.at - b.at);
    for (const { at, text, cls } of pending) {
      const line = document.createElement('div');
      line.className = cls;
      const since = (at - S.probedAt) / 1000;
      line.textContent = `${clock(performance.timeOrigin + S.t0 + at)} +${since.toFixed(5).padStart(10, '0')} ${text}`;
      box.appendChild(line);
    }
    pending.length = 0;
    while (box.childElementCount > LOG_LINES) box.firstElementChild!.remove();
  };

  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current!;
    const rate = CELLS / (dur * 0.85);
    const seg = CELLS / PROBES;
    const probeDone = seg / rate;
    const progress = Math.min(seg, ms * rate);
    const done = ms >= probeDone;
    if (done && S.probedAt === null) S.probedAt = probeDone;

    // Which cell each probe is on (while probing, its frontier; after, its scrub head).
    const heads = S.probes.map((p) => (done ? (p.start + Math.floor((ms - probeDone) / SCRUB_MS)) % CELLS : p.start + Math.floor(progress)));
    const offsetIn = (i: number) => {
      // How far cell i is into its probe's segment, and that probe.
      let k = PROBES - 1;
      while (k > 0 && i < S.probes[k]!.start) k--;
      return { k, off: i - S.probes[k]!.start };
    };
    const active = (i: number) => S.writes.some((x) => x.i === i && ms - x.at < 900);

    if (done) {
      // Checks cleared since last frame, each logged with the time it actually happened.
      S.probes.forEach((p, k) => {
        // Probes are staggered through each tick; a check is logged once its time has come.
        const stagger = (k * SCRUB_MS) / PROBES;
        const step = Math.floor((ms - probeDone - stagger) / SCRUB_MS);
        // Back from a hidden tab: only the most recent checks are worth logging.
        p.next = Math.max(p.next, step - LOG_LINES);
        for (; p.next <= step; p.next++) {
          const i = (p.start + p.next) % CELLS;
          const status = S.bad.has(i) ? 'REMAP' : active(i) ? 'BUSY' : 'PASS';
          // No check takes exactly the same time.
          const at = Math.min(ms, probeDone + p.next * SCRUB_MS + stagger + Math.random() * 7);
          log(at, `· ${p.id} ${addr(i)} ${status}`, `chk ${status.toLowerCase()}`);
        }
      });
      // Other processes reading and writing; clients come back now and then.
      if (ms - S.nextWrite > 3000) S.nextWrite = ms - 3000;
      while (ms >= S.nextWrite) {
        const at = Math.max(S.nextWrite, probeDone);
        let i: number;
        do i = Math.floor(Math.random() * CELLS); while (S.bad.has(i));
        const reuse = S.clients.length > 0 && Math.random() < 0.55;
        const client = reuse ? S.clients[Math.floor(Math.random() * S.clients.length)]! : randHex(8);
        if (!reuse) { S.clients.push(client); if (S.clients.length > 64) S.clients.shift(); }
        const [op, sizes] = OPS[Math.floor(Math.random() * OPS.length)]!;
        const size = sizes[Math.floor(Math.random() * sizes.length)]!;
        S.writes.push({ i, at });
        const sz = size >= 1024 ? `${size / 1024}K` : String(size);
        log(at, `» ${client} ${addr(i, Math.floor(Math.random() * (CELL_SPAN / 16)) * 16)} ${op} ${sz}`, 'proc');
        S.nextWrite = (S.nextWrite || probeDone) + 60 + Math.random() * 260;
      }
      S.writes = S.writes.filter((x) => ms - x.at < 900);
      flush();
      const box = logRef.current;
      if (box) box.scrollTop = box.scrollHeight;
    }

    const pad = 8, foot = 16;
    const cw = (w - pad * 2) / COLS, ch = (h - pad * 2 - foot) / ROWS, gap = Math.max(1, Math.min(cw, ch) * 0.18);
    ctx.font = '10px ui-monospace, monospace';
    for (let i = 0; i < CELLS; i++) {
      const x = pad + (i % COLS) * cw, y = pad + Math.floor(i / COLS) * ch;
      const bw = cw - gap, bh = ch - gap;
      const { off } = offsetIn(i);
      if (off >= progress) {
        ctx.fillStyle = fade(ink.dim, 0.18);
        ctx.fillRect(x, y, bw, bh);
        continue;
      }
      if (S.bad.has(i)) {
        // Flashes amber for a moment after a probe reaches it, then sits remapped: hollow, outlined.
        const reachedAt = off / rate;
        if (ms - reachedAt < 650) {
          ctx.fillStyle = Math.floor((ms - reachedAt) / 110) % 2 ? AMBER : fade(AMBER, 0.35);
          ctx.fillRect(x, y, bw, bh);
        } else {
          ctx.strokeStyle = ink.em;
          ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
        }
        continue;
      }
      let a = 0.55;
      if (!done && heads.some((hd) => hd - 1 === i)) a = 1;
      if (done) {
        // Cells behind a scrub head fade from bright back to resting.
        for (const hd of heads) { const behind = (hd - i + CELLS) % CELLS; if (behind < 10) a = Math.max(a, 1 - behind / 10); }
      }
      for (const wr of S.writes) if (wr.i === i) a = Math.max(a, 1 - (ms - wr.at) / 900);
      ctx.fillStyle = a > 0.9 ? ink.em : fade(ink.fg, a);
      ctx.fillRect(x, y, bw, bh);
    }

    ctx.fillStyle = ink.dim;
    ctx.fillText(done ? `ECC OK  REMAP ${S.bad.size}` : `PROBE ${Math.round((progress / seg) * 100)}%`, pad, h - 5);
  }, dur);

  return (
    <Panel title="MEMORY MAP" status="6.02e23 YB" area="memory">
      <canvas ref={ref} />
      <div className="cos-boot-log" ref={logRef} />
    </Panel>
  );
}
