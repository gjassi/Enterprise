/**
 * More boot instruments: kernel threads, firmware signature, compositor,
 * relay network, peripherals, session and the telemetry strip. Same rules as
 * BootPanels.tsx: each wakes with its check (the strip with the first one),
 * plays through it, then idles for as long as the boot screen stays up.
 */
import { useRef } from 'react';
import { Rng, hashSeed } from '@enterprise/shared';
import { AMBER, Panel, SIGILS, ease, fade, hex, randHex, sigil, useCanvasLoop, type Ink } from './BootPanels';
import { os } from './store';

const RED = '#ff4d4d';
const FONT = '10px ui-monospace, monospace';
const SMALL = '9px ui-monospace, monospace';
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const footer = (ctx: CanvasRenderingContext2D, ink: Ink, h: number, text: string, color = ink.dim) => {
  ctx.font = FONT; ctx.fillStyle = color; ctx.fillText(text, 8, h - 5);
};

/* ------------------------------------------------------------------------ */
/* Kernel threads: 128 cores come online, thousands of threads spread across
   them; afterwards a live heat map, threads hopping core to core, and a load
   trace. */

const CORES = 128, CORE_COLS = 32;
const CORE_WAVES = Array.from({ length: CORES }, (_, i) => {
  const r = new Rng(hashSeed('boot-core', i));
  return [r.range(0.3, 1.4), r.range(0, 7), r.range(2, 5), r.range(0, 7)] as const;
});

export function KernelPanel({ dur }: { dur: number }) {
  const st = useRef({ hops: [] as { a: number; b: number; at: number }[], nextHop: 0, hist: [] as number[], nextSample: 0, ctx: 0 });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, p = ms / dur, s = ms / 1000;
    const online = (i: number) => p >= 0.08 + (0.6 * i) / CORES;
    const load = (i: number) => {
      const [a, b, c, d] = CORE_WAVES[i]!;
      return clamp01(0.5 + 0.3 * Math.sin(s * a + b) + 0.18 * Math.sin(s * c + d));
    };
    const gridH = (h - 20) * 0.62, cw = (w - 16) / CORE_COLS, ch = gridH / (CORES / CORE_COLS);
    const centre = (i: number) => [8 + (i % CORE_COLS) * cw + cw / 2, 8 + Math.floor(i / CORE_COLS) * ch + ch / 2] as const;

    let sum = 0, up = 0;
    for (let i = 0; i < CORES; i++) {
      const [cx, cy] = centre(i);
      if (!online(i)) { ctx.strokeStyle = fade(ink.dim, 0.35); ctx.strokeRect(cx - cw / 2 + 1.5, cy - ch / 2 + 1.5, cw - 3, ch - 3); continue; }
      const l = load(i); sum += l; up++;
      ctx.fillStyle = l > 0.9 ? ink.em : fade(ink.fg, 0.12 + 0.7 * l);
      ctx.fillRect(cx - cw / 2 + 1, cy - ch / 2 + 1, cw - 2, ch - 2);
    }

    // Threads migrating between cores.
    if (up > 1) {
      if (ms - S.nextHop > 500) S.nextHop = ms;
      while (ms >= S.nextHop) {
        const a = Math.floor(Math.random() * up), b = Math.floor(Math.random() * up);
        if (a !== b) S.hops.push({ a, b, at: S.nextHop });
        S.nextHop += 12 + Math.random() * 40;
      }
    }
    S.hops = S.hops.filter((x) => ms - x.at < 450);
    for (const hp of S.hops) {
      const [ax, ay] = centre(hp.a), [bx, by] = centre(hp.b), k = 1 - (ms - hp.at) / 450;
      ctx.strokeStyle = fade(ink.em, 0.5 * k);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }

    // Load trace.
    const avg = up ? (sum / up) * (up / CORES) : 0;
    if (ms >= S.nextSample) { S.hist.push(avg); S.nextSample = ms + 100; if (S.hist.length > Math.max(20, Math.floor(w / 3))) S.hist.shift(); }
    const top = gridH + 12, bottom = h - 17;
    ctx.strokeStyle = fade(ink.dim, 0.5);
    ctx.beginPath(); ctx.moveTo(8, bottom); ctx.lineTo(w - 8, bottom); ctx.stroke();
    ctx.strokeStyle = ink.fg;
    ctx.beginPath();
    S.hist.forEach((v, i) => {
      const x = w - 8 - (S.hist.length - 1 - i) * 3, y = bottom - v * (bottom - top);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();

    const threads = Math.floor(ease(p / 0.8) * 4096 + (p > 1 ? Math.sin(s * 0.7) * 37 : 0));
    S.ctx = S.ctx * 0.95 + (1.6e6 + avg * 9e5 + Math.random() * 4e4) * 0.05;
    footer(ctx, ink, h, `CORES ${up}/${CORES}  THR ${threads.toLocaleString('en-US')}  LOAD ${(avg * 100).toFixed(1)}%  CTX/s ${(S.ctx / 1e6).toFixed(2)}M`);
  }, dur);
  return <Panel title="KERNEL THREADS" status="sched · smp" area="kernel"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Firmware signature: hex scrolls past while the hash resolves character by
   character; on a match a seal draws itself, with the four sigils in reading
   order. Afterwards the seal turns, and every so often it all re-verifies. */

const FW_HASH = (() => { const r = new Rng(hashSeed('fw-9.0.4')); return Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(r.next() * 16)]!).join(''); })();
const dumpLine = (n: number, bytes = 8) => `${hex(n * bytes * 2, 6)} ${Array.from({ length: bytes }, (_, j) => hex(hashSeed('fw-dump', n, j) & 0xff, 2)).join(' ')}`;

export function SignaturePanel({ dur }: { dur: number }) {
  const st = useRef({ verifyAt: 0, verifyMs: dur * 0.85, next: dur + 25000 });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, s = ms / 1000;
    if (ms >= S.next) { S.verifyAt = ms; S.verifyMs = 1800; S.next = ms + 25000 + Math.random() * 10000; }
    const v = (ms - S.verifyAt) / S.verifyMs;
    const verifying = v < 1;
    ctx.font = SMALL;
    const cwid = ctx.measureText('0').width;
    // Wide: hash over the dump on the left, the seal on the right. Tall: hash and a short dump side by side, the seal under them.
    const tall = h > w * 0.75 || w < 260;

    // The hash: each character churns until its turn comes.
    for (let i = 0; i < 64; i++) {
      const locked = v >= 0.08 + (0.8 * i) / 64;
      const c = locked ? FW_HASH[i]! : '0123456789abcdef'[hashSeed('churn', i, Math.floor(ms / 55)) & 15]!;
      ctx.fillStyle = locked ? ink.em : fade(ink.dim, 0.9);
      ctx.fillText(c, 8 + (i % 16) * cwid, 13 + Math.floor(i / 16) * 11);
    }
    // Hex dump: scrolls while verifying.
    const first = verifying ? Math.floor(ms / 35) : Math.floor((S.verifyAt + S.verifyMs) / 35);
    ctx.fillStyle = verifying ? fade(ink.fg, 0.7) : fade(ink.dim, 0.8);
    if (tall) {
      const dx = 8 + 16 * cwid + 10;
      // Just the bytes, no address: the column is narrow.
      if (w - dx - 6 >= 11 * cwid) for (let k = 0; k < 4; k++) ctx.fillText(dumpLine(first + k, 4).slice(7), dx, 13 + k * 11);
    } else {
      const dumpTop = 13 + 4 * 11 + 6, dumpLines = Math.max(1, Math.floor((h - 18 - dumpTop) / 11));
      for (let k = 0; k < dumpLines; k++) ctx.fillText(dumpLine(first + k), 8, dumpTop + k * 11);
    }

    // The seal.
    const firstDone = ms >= dur * 0.85;
    const draw = firstDone ? 1 : ease((v - 0.82) / 0.18);
    if (draw > 0) {
      const sealTop = 13 + 4 * 11, sealBot = h - 20;
      const cx = tall ? w / 2 : w * 0.79, cy = tall ? (sealTop + sealBot) / 2 : h * 0.44;
      const r = tall ? Math.max(8, Math.min(w * 0.32, (sealBot - sealTop) / 2 - 4)) : Math.min(w * 0.17, h * 0.36);
      const flash = verifying && firstDone ? 0.5 + 0.5 * Math.sin(ms / 60) : 0;
      ctx.strokeStyle = flash ? fade(ink.em, 0.4 + flash * 0.6) : ink.fg;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * draw); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2 * draw); ctx.stroke();
      // A twelve-point star, turning slowly.
      ctx.beginPath();
      const pts = Math.floor(24 * draw);
      for (let k = 0; k <= pts; k++) {
        const a = s * 0.05 + (k / 24) * Math.PI * 2 * 5;
        const x = cx + Math.cos(a) * r * 0.92, y = cy + Math.sin(a) * r * 0.92;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = fade(ink.fg, 0.55); ctx.stroke();
      if (draw >= 1) {
        ctx.strokeStyle = ink.em;
        SIGILS.forEach((kind, k) => {
          const a = -s * 0.08 + (k * Math.PI) / 2 - Math.PI / 2;
          sigil(ctx, kind, cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68, r * 0.13);
        });
      }
    }
    footer(ctx, ink, h, verifying ? `FW 9.0.4  VERIFY ${Math.floor(clamp01(v) * 100)}%` : 'FW 9.0.4  SHA3-512  MATCH', verifying ? ink.dim : ink.fg);
  }, dur);
  return <Panel title="FIRMWARE SIGNATURE" status="rev 9.0.4" area="signature"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Compositor: the desktop's own windows (from the saved layout) stack up as
   an exploded wireframe that breathes, a refresh line sweeps the screen, and
   the frame-time graph is real: it is this panel's own frame times. */

export function CompositorPanel({ dur }: { dur: number }) {
  const st = useRef<{ wins: { x: number; y: number; w: number; h: number }[]; desk: { w: number; h: number }; frames: number[]; last: number } | null>(null);
  if (!st.current) {
    const s = os.get(), desk = { w: innerWidth || 1600, h: innerHeight || 900 };
    let wins = s.zOrder.map((id) => s.windows[id]).filter((x) => x?.open && !x.minimized && x.rect).map((x) => x!.rect!);
    if (!wins.length) {
      const r = new Rng(hashSeed('boot-fake-windows'));
      wins = Array.from({ length: 5 }, () => ({ x: r.range(0, desk.w * 0.5), y: r.range(0, desk.h * 0.4), w: r.range(desk.w * 0.25, desk.w * 0.5), h: r.range(desk.h * 0.3, desk.h * 0.55) }));
    }
    st.current = { wins, desk, frames: [], last: 0 };
  }
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current!, p = ms / dur, s = ms / 1000;
    if (S.last) { S.frames.push(ms - S.last); if (S.frames.length > 48) S.frames.shift(); }
    S.last = ms;

    // Wide: frame times on the left, the screen on the right. Tall: the screen on top, frame times under it.
    const tall = h > w * 1.1 || w < 220;
    const gw = tall ? w - 16 : w * 0.26, gTop = tall ? h * 0.58 : 10, gBot = tall ? h - 34 : h - 20;
    ctx.strokeStyle = fade(ink.dim, 0.6);
    const line16 = gBot - (16.7 / 40) * (gBot - gTop);
    ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(8, line16); ctx.lineTo(8 + gw, line16); ctx.stroke(); ctx.setLineDash([]);
    const bw = gw / 48;
    S.frames.forEach((f, i) => {
      const bh = Math.min(1, f / 40) * (gBot - gTop);
      ctx.fillStyle = f > 20 ? AMBER : fade(ink.fg, 0.7);
      ctx.fillRect(8 + i * bw, gBot - bh, Math.max(1, bw - 1), bh);
    });

    // The screen and its windows.
    const fx0 = tall ? 12 : gw + 24, fw = tall ? w - 24 - 9 * 4 : w - fx0 - 12, fh = tall ? gTop - 30 : h - 30;
    const scale = Math.min(fw / S.desk.w, fh / S.desk.h);
    // Tall: room above for the exploded layers to rise into.
    const sw = S.desk.w * scale, sh = S.desk.h * scale, ox = fx0 + (fw - sw) / 2, oy = tall ? 14 + (fh - sh) / 2 + 12 : 8 + (fh - sh) / 2;
    ctx.strokeStyle = fade(ink.dim, 0.9);
    ctx.strokeRect(ox, oy, sw, sh);
    const shown = S.wins.filter((_, i) => p >= 0.1 + (0.55 * i) / S.wins.length);
    const explode = p < 1 ? 1 - ease((p - 0.7) / 0.3) * 0.6 : 0.4 + 0.35 * Math.sin(s * 0.35);
    shown.forEach((r, z) => {
      const dx = z * 9 * explode, dy = -z * 6 * explode;
      const x = ox + r.x * scale + dx, y = oy + r.y * scale + dy, ww = r.w * scale, hh = r.h * scale;
      ctx.fillStyle = fade(ink.bg, 0.75);
      ctx.fillRect(x, y, ww, hh);
      ctx.strokeStyle = z === shown.length - 1 ? ink.em : fade(ink.fg, 0.8);
      ctx.strokeRect(x + 0.5, y + 0.5, ww, hh);
      ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.lineTo(x + ww, y + 5); ctx.stroke();
    });
    // Refresh sweep.
    const sy = oy + ((ms / 1400) % 1) * sh;
    ctx.strokeStyle = fade(ink.em, 0.35);
    ctx.beginPath(); ctx.moveTo(ox, sy); ctx.lineTo(ox + sw, sy); ctx.stroke();

    const avg = S.frames.length ? S.frames.reduce((a, b) => a + b, 0) / S.frames.length : 16.7;
    if (tall) {
      ctx.font = FONT; ctx.fillStyle = ink.dim;
      ctx.fillText(`SURF ${shown.length}  VSYNC`, 8, h - 19);
      ctx.fillText(`${Math.round(1000 / avg)} Hz  ${avg.toFixed(2)} ms`, 8, h - 5);
    } else footer(ctx, ink, h, `SURF ${shown.length}  ${Math.round(1000 / avg)} Hz  ${avg.toFixed(2)} ms  VSYNC`);
  }, dur);
  return <Panel title="COMPOSITOR" status="layers · wireframe" area="compositor"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Relay network: a scope trace locks from noise to a clean wave as each buoy
   answers; afterwards packets run the links, latencies jitter, and now and
   then a buoy drops out and comes back. */

const BUOY_NAMES = ['HALDEN-1', 'HALDEN-3', 'BEZZRAH-2', 'TOLLMOUTH', 'VARN-ULO', 'GAP-7', 'CONCOURSE', 'BETA-DEPOT', 'SEPTARCH', 'LOOM-4', 'ORRERY-9', 'SPINDLE-2', 'KAEL-11', 'DREN-5'];
const BUOYS = (() => {
  const r = new Rng(hashSeed('boot-buoys'));
  const pts: { x: number; y: number; rtt: number }[] = [];
  for (let tries = 0; pts.length < BUOY_NAMES.length && tries < 2000; tries++) {
    const q = { x: r.range(0.06, 0.9), y: r.range(0.12, 0.85), rtt: r.range(18, 140) };
    if (pts.every((o) => Math.hypot((o.x - q.x) * 2, o.y - q.y) > 0.24)) pts.push(q);
  }
  return pts;
})();
const LINKS = (() => {
  const set = new Set<string>(), out: [number, number][] = [];
  BUOYS.forEach((b, i) => {
    BUOYS.map((o, j) => ({ j, d: Math.hypot((o.x - b.x) * 2, o.y - b.y) })).filter((o) => o.j !== i).sort((a, c) => a.d - c.d).slice(0, 2).forEach(({ j }) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!set.has(key)) { set.add(key); out.push([i, j]); }
    });
  });
  return out;
})();

export function RelayPanel({ dur }: { dur: number }) {
  const st = useRef({ packets: [] as { l: number; fwd: boolean; at: number; len: number }[], nextPkt: 0, down: null as null | { i: number; until: number }, back: null as null | { i: number; at: number }, nextDrop: dur + 9000, sent: [] as number[] });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, p = ms / dur, s = ms / 1000, N = BUOYS.length;
    const answeredAt = (i: number) => dur * (0.12 + (0.7 * i) / N);
    if (S.down && ms >= S.down.until) { S.back = { i: S.down.i, at: ms }; S.down = null; }
    if (p >= 1 && !S.down && ms >= S.nextDrop) {
      const until = ms + 3000 + Math.random() * 2500;
      S.down = { i: Math.floor(Math.random() * N), until };
      S.nextDrop = until + 9000 + Math.random() * 12000;
    }
    const up = (i: number) => ms >= answeredAt(i) && !(S.down && S.down.i === i);
    const upCount = BUOYS.filter((_, i) => up(i)).length;

    // Scope, left: locks as buoys answer; glitches while one is down.
    const sw = w * 0.28, top = 10, bot = h - 20, mid = (top + bot) / 2, amp = (bot - top) * 0.38;
    ctx.strokeStyle = fade(ink.dim, 0.45);
    ctx.beginPath();
    for (let k = 0; k <= 4; k++) { ctx.moveTo(8, top + (k / 4) * (bot - top)); ctx.lineTo(8 + sw, top + (k / 4) * (bot - top)); }
    for (let k = 0; k <= 6; k++) { ctx.moveTo(8 + (k / 6) * sw, top); ctx.lineTo(8 + (k / 6) * sw, bot); }
    ctx.stroke();
    const lock = S.down ? 0.55 : Math.min(1, upCount / N);
    ctx.strokeStyle = lock > 0.95 ? ink.em : ink.fg;
    ctx.beginPath();
    for (let k = 0; k <= 140; k++) {
      const x = 8 + (k / 140) * sw;
      const y = mid + (Math.sin(k * 0.16 + s * 7) * 0.8 * lock + (Math.random() - 0.5) * 1.8 * (1 - lock)) * amp;
      k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();

    // Network, right.
    const nx = sw + 26, nw = w - nx - 14, nh = h - 28;
    const at = (i: number) => [nx + BUOYS[i]!.x * nw, 6 + BUOYS[i]!.y * nh] as const;
    for (const [a, b] of LINKS) {
      const [ax, ay] = at(a), [bx, by] = at(b);
      const ok = up(a) && up(b);
      if (!ok && !(ms >= answeredAt(a) && ms >= answeredAt(b))) continue;
      ctx.strokeStyle = ok ? fade(ink.dim, 0.9) : fade(AMBER, 0.6);
      ctx.setLineDash(ok ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
    ctx.setLineDash([]);
    // Packets.
    if (ms - S.nextPkt > 1000) S.nextPkt = ms;
    while (ms >= S.nextPkt) {
      const l = Math.floor(Math.random() * LINKS.length), [a, b] = LINKS[l]!;
      if (up(a) && up(b)) { S.packets.push({ l, fwd: Math.random() < 0.5, at: S.nextPkt, len: 500 + Math.random() * 800 }); S.sent.push(S.nextPkt); }
      S.nextPkt += 8 + Math.random() * 30;
    }
    S.packets = S.packets.filter((k) => ms - k.at < k.len);
    S.sent = S.sent.filter((t) => ms - t < 1000);
    for (const k of S.packets) {
      const [a, b] = LINKS[k.l]!, t = (ms - k.at) / k.len;
      const [ax, ay] = at(k.fwd ? a : b), [bx, by] = at(k.fwd ? b : a);
      ctx.fillStyle = t > 0.85 ? ink.em : ink.fg;
      ctx.fillRect(ax + (bx - ax) * t - 1, ay + (by - ay) * t - 1, 2, 2);
    }
    // Buoys.
    ctx.font = SMALL;
    let rttSum = 0;
    BUOYS.forEach((b, i) => {
      if (ms < answeredAt(i)) return;
      const [x, y] = at(i), down = !up(i);
      // Rings out when it first answers, and again when it comes back.
      const since = S.back?.i === i ? ms - S.back.at : ms - answeredAt(i);
      ctx.strokeStyle = down ? AMBER : ink.em;
      ctx.strokeRect(x - 2.5, y - 2.5, 5, 5);
      if (since < 700) { ctx.strokeStyle = fade(ink.em, 1 - since / 700); ctx.beginPath(); ctx.arc(x, y, 3 + since / 40, 0, Math.PI * 2); ctx.stroke(); }
      const rtt = b.rtt + Math.sin(s * 1.3 + i) * 4 + Math.random() * 2;
      if (!down) rttSum += rtt;
      ctx.fillStyle = down ? AMBER : fade(ink.fg, 0.8);
      ctx.fillText(BUOY_NAMES[i]!, x + 5, y - 2);
      ctx.fillStyle = fade(ink.dim, 0.95);
      ctx.fillText(down ? 'LOST' : `${rtt.toFixed(1)}ms`, x + 5, y + 8);
    });
    const live = BUOYS.filter((_, i) => up(i)).length;
    footer(ctx, ink, h, `BUOYS ${live}/${N}  RTT ${(live ? rttSum / live : 0).toFixed(1)} ms  PKT/s ${S.sent.length}`, S.down ? AMBER : ink.dim);
  }, dur);
  return <Panel title="RELAY NETWORK" status="buoys · mesh" area="relay"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Peripherals: devices check in one by one; an unknown one is quarantined.
   Afterwards devices blink with use, and now and then something unknown
   knocks and is refused. The operator's own keyboard and pointer don't react
   to real input yet: pokePeripheral() is the way in, for later. */

const DEVICES = ['DRILL', 'CARGO', 'RELAY', 'DISPLAY', 'KEYBD', 'POINTER', 'SENSOR', 'BEACON', 'COOLANT', 'LIDAR', 'WINCH'] as const;
type Device = (typeof DEVICES)[number];
const pokes: { name: Device; at: number }[] = [];
/** Light a device on the peripherals panel, if it is up (e.g. later: the keyboard, when the operator types). */
export function pokePeripheral(name: Device) { pokes.push({ name, at: performance.now() }); }

function deviceIcon(ctx: CanvasRenderingContext2D, d: Device, x: number, y: number, r: number) {
  ctx.beginPath();
  switch (d) {
    case 'DRILL': ctx.moveTo(x - r * 0.6, y - r * 0.6); ctx.lineTo(x + r * 0.6, y - r * 0.6); ctx.lineTo(x, y + r); ctx.closePath(); ctx.moveTo(x, y - r); ctx.lineTo(x, y - r * 0.6); break;
    case 'CARGO': ctx.rect(x - r * 0.8, y - r * 0.6, r * 1.6, r * 1.2); ctx.moveTo(x - r * 0.8, y - r * 0.6); ctx.lineTo(x + r * 0.8, y + r * 0.6); ctx.moveTo(x + r * 0.8, y - r * 0.6); ctx.lineTo(x - r * 0.8, y + r * 0.6); break;
    case 'RELAY': ctx.moveTo(x, y + r); ctx.lineTo(x, y - r * 0.3); ctx.moveTo(x - r * 0.5, y - r * 0.5); ctx.arc(x, y - r * 0.3, r * 0.5, Math.PI * 1.15, Math.PI * 1.85); ctx.moveTo(x - r * 0.9, y - r * 0.7); ctx.arc(x, y - r * 0.3, r * 0.95, Math.PI * 1.15, Math.PI * 1.85); break;
    case 'DISPLAY': ctx.rect(x - r, y - r * 0.7, r * 2, r * 1.2); ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r); ctx.moveTo(x - r * 0.5, y + r); ctx.lineTo(x + r * 0.5, y + r); break;
    case 'KEYBD': ctx.rect(x - r, y - r * 0.45, r * 2, r * 0.9); for (let k = -2; k <= 2; k++) { ctx.moveTo(x + k * r * 0.35, y - r * 0.1); ctx.lineTo(x + k * r * 0.35 + 1, y - r * 0.1); } ctx.moveTo(x - r * 0.5, y + r * 0.2); ctx.lineTo(x + r * 0.5, y + r * 0.2); break;
    case 'POINTER': ctx.moveTo(x - r * 0.5, y - r); ctx.lineTo(x - r * 0.5, y + r * 0.6); ctx.lineTo(x - r * 0.1, y + r * 0.2); ctx.lineTo(x + r * 0.3, y + r); ctx.moveTo(x - r * 0.1, y + r * 0.2); ctx.lineTo(x + r * 0.5, y + r * 0.2); ctx.closePath(); break;
    case 'SENSOR': ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.moveTo(x + r * 0.2, y); ctx.arc(x, y, r * 0.2, 0, Math.PI * 2); break;
    case 'BEACON': ctx.moveTo(x, y - r * 0.6); ctx.lineTo(x + r * 0.6, y); ctx.lineTo(x, y + r * 0.6); ctx.lineTo(x - r * 0.6, y); ctx.closePath(); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; ctx.moveTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } break;
    case 'COOLANT': ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.6, y + r * 0.1); ctx.arc(x, y + r * 0.25, r * 0.6, 0, Math.PI); ctx.lineTo(x, y - r); break;
    case 'LIDAR': for (let k = 1; k <= 3; k++) { ctx.moveTo(x + (r * k) / 3, y + r * 0.4); ctx.arc(x, y + r * 0.4, (r * k) / 3, 0, -Math.PI, true); } break;
    case 'WINCH': ctx.arc(x, y - r * 0.3, r * 0.5, 0, Math.PI * 2); ctx.moveTo(x + r * 0.5, y - r * 0.3); ctx.lineTo(x + r * 0.5, y + r * 0.6); ctx.arc(x + r * 0.25, y + r * 0.6, r * 0.25, 0, Math.PI); break;
  }
  ctx.stroke();
}

export function PeripheralsPanel({ dur }: { dur: number }) {
  const st = useRef({ blinks: [] as { i: number; at: number }[], nextBlink: 0, knock: null as null | number, nextKnock: dur + 12000, refused: 0, t0: performance.now() });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, p = ms / dur;
    const cols = 6, rows = 2, cw = (w - 16) / cols, ch = (h - 20) / rows, r = Math.min(cw * 0.22, ch * 0.24);
    const upAt = (i: number) => dur * (0.08 + (0.55 * i) / DEVICES.length);
    // Activity, and pokes from elsewhere.
    if (p >= 1) {
      if (ms - S.nextBlink > 1000) S.nextBlink = ms;
      while (ms >= S.nextBlink) { S.blinks.push({ i: Math.floor(Math.random() * DEVICES.length), at: S.nextBlink }); S.nextBlink += 60 + Math.random() * 180; }
      while (pokes.length) { const k = pokes.shift()!; S.blinks.push({ i: DEVICES.indexOf(k.name), at: k.at - S.t0 }); }
      if (S.knock === null && ms >= S.nextKnock) S.knock = ms;
    }
    S.blinks = S.blinks.filter((b) => ms - b.at < 260);

    ctx.font = SMALL;
    DEVICES.forEach((d, i) => {
      const x = 8 + (i % cols) * cw + cw / 2, y = 8 + Math.floor(i / cols) * ch + ch / 2 - 5;
      if (ms < upAt(i)) { ctx.fillStyle = fade(ink.dim, 0.4); ctx.fillText('·', x - 2, y); return; }
      const lit = S.blinks.some((b) => b.i === i) || ms - upAt(i) < 300;
      ctx.strokeStyle = lit ? ink.em : fade(ink.fg, 0.75);
      deviceIcon(ctx, d, x, y, r);
      ctx.fillStyle = lit ? ink.em : fade(ink.dim, 0.95);
      ctx.fillText(d, x - ctx.measureText(d).width / 2, y + r + 10);
    });

    // The quarantine slot: the boot's unknown device, then whatever knocks later.
    const qx = 8 + 5 * cw + cw / 2, qy = 8 + ch + ch / 2 - 5;
    let state: 'empty' | 'unknown' | 'quarantined' | 'knock' | 'refused' = 'empty';
    if (p >= 0.7 && p < 0.88) state = 'unknown';
    else if (p >= 0.88) state = 'quarantined';
    if (S.knock !== null) {
      const k = ms - S.knock;
      if (k < 1600) state = 'knock';
      else if (k < 2700) state = 'refused';
      else { S.knock = null; S.refused++; S.nextKnock = ms + 14000 + Math.random() * 14000; }
    }
    if (state !== 'empty') {
      const blink = Math.floor(ms / 120) % 2 === 0;
      const color = state === 'refused' ? RED : state === 'quarantined' ? fade(ink.dim, 0.95) : blink ? AMBER : fade(AMBER, 0.4);
      ctx.strokeStyle = color; ctx.fillStyle = color;
      ctx.setLineDash([2, 2]); ctx.strokeRect(qx - r, qy - r, r * 2, r * 2); ctx.setLineDash([]);
      ctx.font = FONT; ctx.fillText('??', qx - ctx.measureText('??').width / 2, qy + 3.5);
      if (state === 'quarantined' || state === 'refused') { ctx.beginPath(); ctx.moveTo(qx - r, qy - r); ctx.lineTo(qx + r, qy + r); ctx.moveTo(qx + r, qy - r); ctx.lineTo(qx - r, qy + r); ctx.stroke(); }
      ctx.font = SMALL;
      const label = state === 'refused' ? 'REFUSED' : state === 'knock' ? 'KNOCK' : state === 'quarantined' ? 'QUAR' : 'UNKNOWN';
      ctx.fillText(label, qx - ctx.measureText(label).width / 2, qy + r + 10);
    }
    const devUp = DEVICES.filter((_, i) => ms >= upAt(i)).length;
    footer(ctx, ink, h, `DEV ${devUp}  QUAR ${p >= 0.88 ? 1 : 0}  REFUSED ${S.refused}`, state === 'knock' || state === 'refused' ? AMBER : ink.dim);
  }, dur);
  return <Panel title="PERIPHERALS" status="bus scan" area="peripherals"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Session: the operator is hashed into a fingerprint of sigils, mirrored like
   a seal; the same operator always gets the same pattern. Afterwards it
   breathes, each kind flaring in reading order, and the session TTL counts down. */

export function SessionPanel({ dur, operator }: { dur: number; operator?: string | null }) {
  const st = useRef({ sid: randHex(12) });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, p = ms / dur, s = ms / 1000;
    const who = operator ?? (operator === null ? 'no-operator' : '');
    // Wide: the print on the left, readouts beside it. Tall: the print on top, readouts under it.
    const tall = h > w * 0.75 || w < 260;
    const size = tall ? Math.max(28, Math.min(w - 24, h - 26 - 4 * 13 - 10)) : Math.min(h - 26, w * 0.5);
    const cell = size / 7, gx = tall ? (w - size) / 2 : 10, gy = tall ? 8 : 6 + (h - 22 - size) / 2;
    const flare = (kind: number) => (p >= 1 ? Math.max(0, Math.sin(((s - kind * 1.1) / 8) * Math.PI * 2)) ** 10 : 0);
    let n = 0;
    for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) {
      const half = col <= 3 ? col : 6 - col;
      const v = who ? hashSeed('session-print', who, row, half) % 6 : 0;
      const order = row * 7 + col;
      const shown = who && p >= 0.25 + (0.55 * order) / 49;
      const x = gx + col * cell + cell / 2, y = gy + row * cell + cell / 2;
      if (!shown) {
        ctx.fillStyle = fade(ink.dim, 0.5);
        ctx.fillRect(x - 1, y - 1, 2, 2);
        continue;
      }
      if (v < 2) continue;
      const kind = v - 2, f = flare(kind);
      n++;
      ctx.lineWidth = 1 + f * 0.6;
      ctx.strokeStyle = f > 0.15 ? ink.em : fade(ink.fg, 0.85);
      if (f > 0.15) { ctx.shadowColor = ink.fg; ctx.shadowBlur = f * 8; }
      sigil(ctx, SIGILS[kind]!, x, y, cell * 0.3 * (1 + 0.06 * Math.sin(s * 0.8 + order)));
      ctx.shadowBlur = 0; ctx.lineWidth = 1;
    }
    ctx.strokeStyle = fade(ink.dim, 0.7);
    ctx.strokeRect(gx - 3, gy - 3, size + 6, size + 6);

    // Readouts.
    const tx = tall ? 8 : gx + size + 16, ty = tall ? gy + size + 16 : 18;
    ctx.font = SMALL;
    const lines: [string, string][] = [
      [S.sid.slice(0, 4) + ' ' + S.sid.slice(4, 8) + ' ' + S.sid.slice(8), ink.em],
      [p < 0.25 ? randHex(8) : hex(hashSeed('session-print', who) >>> 0, 8), ink.fg],
    ];
    if (p >= 1) {
      const left = Math.max(0, 86400 - (ms - dur) / 1000);
      lines.push([`TTL ${[left / 3600, (left / 60) % 60, left % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':')}`, ink.fg]);
      lines.push([`${n} MARKS`, fade(ink.dim, 1)]);
    }
    lines.forEach(([t, c], i) => { ctx.fillStyle = c; ctx.fillText(t, tx, ty + i * 13); });
    footer(ctx, ink, h, p < 1 ? `VERIFY ${Math.floor(clamp01(p) * 100)}%` : operator ? 'AUTH OK' : 'NO OPERATOR', p >= 1 && !operator ? AMBER : ink.dim);
  }, dur);
  return <Panel title="SESSION" status="seal · ttl" area="session"><canvas ref={ref} /></Panel>;
}

/* ------------------------------------------------------------------------ */
/* Telemetry strip: forty channels, sampled ten times a second, each with a
   value and a trace; now and then one spikes past its limit. */

interface Channel { name: string; unit: string; base: number; amp: number; dec: number; hi: number }
const ch = (name: string, unit: string, base: number, amp: number, dec: number, hi: number): Channel => ({ name, unit, base, amp, dec, hi });
const CHANNELS: Channel[] = [
  ...Array.from({ length: 8 }, (_, i) => ch(`CORE${i}`, '°C', 58 + i * 1.5, 9, 1, 78)),
  ...['A', 'B', 'C', 'D'].map((k, i) => ch(`FAN ${k}`, 'rpm', 2400 + i * 180, 520, 0, 3400)),
  ch('3V3', 'V', 3.3, 0.04, 3, 3.42), ch('5V0', 'V', 5.0, 0.06, 3, 5.2), ch('12V', 'V', 12, 0.15, 2, 12.5), ch('48V', 'V', 48, 0.6, 1, 50),
  ch('PWR', 'W', 1840, 260, 0, 2300), ch('BUS', 'kW', 14.2, 1.9, 2, 17.5), ch('COOL', '°C', 21, 2.2, 1, 26), ch('FLOW', 'L/m', 38, 4, 1, 46),
  ch('RAD', 'kW', 9.6, 1.4, 2, 12), ch('HULL', 'kPa', 101.3, 0.6, 1, 102.5), ch('O2', '%', 20.9, 0.25, 2, 21.6), ch('CO2', 'ppm', 640, 80, 0, 900),
  ch('HUM', '%', 41, 3, 1, 50), ch('VIB', 'µm', 3.2, 1.4, 2, 6.5), ch('FLUX', 'mT', 0.42, 0.06, 3, 0.55), ch('GRAV', 'mG', 998, 6, 0, 1010),
  ch('RF', 'dBm', -61, 4, 1, -52), ch('SNR', 'dB', 27, 3, 1, 35), ch('ENT', 'kb/s', 96, 12, 1, 125), ch('SKEW', 'ppm', 0.8, 0.5, 2, 2),
  ch('ECC', '/s', 3, 2, 0, 9), ch('IRQ', 'k/s', 182, 24, 0, 240), ch('CTX', 'M/s', 1.9, 0.3, 2, 2.6), ch('NET', 'MB/s', 340, 90, 0, 520),
  ch('DISK', 'MB/s', 210, 70, 0, 380), ch('RADN', 'µSv', 0.31, 0.06, 3, 0.45), ch('DUST', 'µg', 12, 4, 1, 22), ch('NEUT', 'n/s', 4.1, 1.2, 1, 7.5),
];
const HIST = 90;
const CH_WAVES = CHANNELS.map((_, i) => { const r = new Rng(hashSeed('telemetry', i)); return [r.range(0.1, 0.5), r.range(0, 7), r.range(0.8, 2.2), r.range(0, 7)] as const; });

export function TelemetryStrip() {
  const st = useRef({
    hist: CHANNELS.map(() => [] as number[]), walk: CHANNELS.map(() => 0),
    spikes: CHANNELS.map(() => ({ at: -1e9, mag: 0 })), next: 0,
  });
  const ref = useCanvasLoop((ctx, w, h, ms, ink) => {
    const S = st.current, s = ms / 1000;
    // Sample at 10 Hz (catching up at most a second after a hidden tab).
    if (ms - S.next > 1000) S.next = ms - 1000;
    while (ms >= S.next) {
      const t = S.next / 1000;
      CHANNELS.forEach((c, i) => {
        const [w1, p1, w2, p2] = CH_WAVES[i]!;
        S.walk[i] = S.walk[i]! * 0.97 + (Math.random() - 0.5) * 0.25;
        if (Math.random() < 0.0006) S.spikes[i] = { at: S.next, mag: 1.4 + Math.random() };
        const sp = S.spikes[i]!, spike = sp.mag * Math.exp(-(S.next - sp.at) / 700) * (S.next >= sp.at ? 1 : 0);
        const v = c.base + c.amp * (0.55 * Math.sin(t * w1 + p1) + 0.25 * Math.sin(t * w2 + p2) + 0.3 * S.walk[i]! + spike);
        const hst = S.hist[i]!; hst.push(v); if (hst.length > HIST) hst.shift();
      });
      S.next += 100;
    }

    // As many channels as fit: cells at least 70 px wide, up to three rows.
    const cols = Math.max(4, Math.min(20, Math.floor((w - 8) / 70))), rows = Math.max(1, Math.min(3, Math.floor((h - 4) / 28)));
    const cw = (w - 8) / cols, rh = (h - 4) / rows;
    ctx.font = SMALL;
    for (let k = 0; k < Math.min(CHANNELS.length, cols * rows); k++) {
      const c = CHANNELS[k]!, hst = S.hist[k]!, x = 4 + (k % cols) * cw, y = 2 + Math.floor(k / cols) * rh;
      const online = ms >= k * 70;
      ctx.strokeStyle = fade(ink.dim, 0.35);
      ctx.strokeRect(x + 0.5, y + 0.5, cw - 3, rh - 3);
      ctx.fillStyle = fade(ink.dim, 1);
      ctx.fillText(c.name, x + 4, y + 11);
      const v = hst[hst.length - 1];
      const hot = v !== undefined && v > c.hi;
      const text = !online || v === undefined ? '--' : `${v.toFixed(c.dec)}${c.unit}`;
      ctx.fillStyle = hot ? AMBER : ink.em;
      ctx.fillText(text, x + cw - 7 - ctx.measureText(text).width, y + 11);
      if (!online || hst.length < 2) continue;
      let lo = Infinity, hi = -Infinity;
      for (const q of hst) { lo = Math.min(lo, q); hi = Math.max(hi, q); }
      const span = hi - lo || 1, top = y + 15, bot = y + rh - 5;
      ctx.strokeStyle = hot ? AMBER : fade(ink.fg, 0.8);
      ctx.beginPath();
      hst.forEach((q, j) => {
        const px = x + 4 + (j / (HIST - 1)) * (cw - 12), py = bot - ((q - lo) / span) * (bot - top);
        j ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.stroke();
    }
  }, 4000);
  return <Panel title="TELEMETRY" status={`${CHANNELS.length} ch · 10 Hz`} area="telemetry"><canvas ref={ref} /></Panel>;
}
