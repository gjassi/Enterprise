import { useCallback, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import type { AppProps } from '../os/appDef';
import './comet.css';

/*
 * Comet: steer through the dark, sweep up stardust, grow your tail, don't
 * cross it. The field wraps at the edges. Every few pickups a nova appears for
 * a short while, worth five. The game runs on a fixed step drawn to one canvas;
 * React only renders the score line and overlays.
 */

const COLS = 28;
const ROWS = 18;
const START_MS = 140; // ms per step
const MIN_MS = 60;
const NOVA_EVERY = 5;
const NOVA_STEPS = 45;
const BEST_KEY = 'cos9.comet.best';

type Pt = { x: number; y: number };
type Status = 'ready' | 'playing' | 'paused' | 'over';

const DIRS: Record<string, Pt> = {
  ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, W: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, S: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, A: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 }, D: { x: 1, y: 0 },
};

interface Game {
  body: Pt[]; // head first
  dir: Pt;
  queued: Pt[]; // turns pressed since the last step (max 2)
  dust: Pt;
  nova: (Pt & { left: number }) | null;
  eaten: number;
  score: number;
  stars: Pt[]; // background specks, fixed per game
}

const eq = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
const rnd = (n: number) => Math.floor(Math.random() * n);

function freeCell(g: Pick<Game, 'body'> & Partial<Pick<Game, 'dust' | 'nova'>>): Pt {
  for (;;) {
    const p = { x: rnd(COLS), y: rnd(ROWS) };
    if (g.body.some((b) => eq(b, p)) || (g.dust && eq(g.dust, p)) || (g.nova && eq(g.nova, p))) continue;
    return p;
  }
}

function newGame(): Game {
  const y = Math.floor(ROWS / 2);
  const body = [{ x: 8, y }, { x: 7, y }, { x: 6, y }];
  return {
    body, dir: { x: 1, y: 0 }, queued: [], dust: freeCell({ body }), nova: null, eaten: 0, score: 0,
    stars: Array.from({ length: 40 }, () => ({ x: Math.random() * COLS, y: Math.random() * ROWS })),
  };
}

const stepMs = (g: Game) => Math.max(MIN_MS, START_MS - g.eaten * 3);

/** Advance one step. Returns false when the comet crosses its own tail. */
function step(g: Game): boolean {
  const turn = g.queued.shift();
  if (turn) g.dir = turn;
  const head = g.body[0]!;
  const next = { x: (head.x + g.dir.x + COLS) % COLS, y: (head.y + g.dir.y + ROWS) % ROWS };
  const grows = eq(next, g.dust) || (g.nova !== null && eq(next, g.nova));
  // The tail tip moves away this step unless we grow, so it's safe to enter.
  const hits = g.body.slice(0, grows ? undefined : -1).some((b) => eq(b, next));
  if (hits) return false;
  g.body.unshift(next);
  if (eq(next, g.dust)) {
    g.score += 1;
    g.eaten += 1;
    g.dust = freeCell(g);
    if (g.eaten % NOVA_EVERY === 0 && !g.nova) g.nova = { ...freeCell(g), left: NOVA_STEPS };
  } else if (g.nova && eq(next, g.nova)) {
    g.score += 5;
    g.nova = null;
  } else {
    g.body.pop();
  }
  if (g.nova && --g.nova.left <= 0) g.nova = null;
  return true;
}

function cssVar(el: Element, name: string, fallback: string) {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

function draw(canvas: HTMLCanvasElement, g: Game, t: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  const cell = Math.min(W / COLS, H / ROWS);
  const ox = (W - cell * COLS) / 2, oy = (H - cell * ROWS) / 2;
  const bg = cssVar(canvas, '--panel-bg', '#000');
  const fg = cssVar(canvas, '--panel-fg', '#cfc');
  const dim = cssVar(canvas, '--panel-dim', '#585');
  const accent = cssVar(canvas, '--panel-accent', '#3f6');
  const edge = cssVar(canvas, '--panel-edge', '#243');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + 0.5, oy + 0.5, cell * COLS - 1, cell * ROWS - 1);

  ctx.fillStyle = dim;
  for (const s of g.stars) ctx.fillRect(ox + s.x * cell, oy + s.y * cell, Math.max(1, cell / 12), Math.max(1, cell / 12));

  const at = (p: Pt) => [ox + p.x * cell + cell / 2, oy + p.y * cell + cell / 2] as const;

  // Stardust: a small twinkling diamond.
  const [dx, dy] = at(g.dust);
  const r = cell * (0.22 + 0.05 * Math.sin(t / 180));
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(dx, dy - r); ctx.lineTo(dx + r, dy); ctx.lineTo(dx, dy + r); ctx.lineTo(dx - r, dy);
  ctx.fill();

  // Nova: a pulsing ring that blinks when it's about to fade.
  if (g.nova && (g.nova.left > 10 || Math.floor(t / 120) % 2 === 0)) {
    const [nx, ny] = at(g.nova);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.5, cell / 9);
    ctx.beginPath();
    ctx.arc(nx, ny, cell * (0.3 + 0.08 * Math.sin(t / 90)), 0, Math.PI * 2);
    ctx.stroke();
  }

  // Tail fades and narrows toward the end; the head is a bright core.
  const n = g.body.length;
  for (let i = n - 1; i >= 1; i--) {
    const [x, y] = at(g.body[i]!);
    ctx.globalAlpha = 0.25 + 0.6 * (1 - i / n);
    ctx.fillStyle = accent;
    const s = cell * (0.25 + 0.45 * (1 - i / n));
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
  const [hx, hy] = at(g.body[0]!);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(hx, hy, cell * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.arc(hx, hy, cell * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

function readBest() {
  const n = Number(localStorage.getItem(BEST_KEY));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function CometApp({ active, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(newGame());
  const [status, setStatus] = useState<Status>('ready');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(readBest);
  const statusRef = useRef(status);
  statusRef.current = status;

  // Keyboard goes to the game whenever its window is in front.
  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);

  // Losing focus or being hidden pauses a game in progress.
  useEffect(() => { if ((!active || !focused) && statusRef.current === 'playing') setStatus('paused'); }, [active, focused]);

  // Keep the canvas sharp at any window size.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(([e]) => {
      const dpr = devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(e!.contentRect.width * dpr));
      canvas.height = Math.max(1, Math.round(e!.contentRect.height * dpr));
      draw(canvas, game.current, performance.now());
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Fixed-step loop while visible; redraw only (no steps) unless playing.
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const g = game.current;
      if (statusRef.current === 'playing') {
        acc += Math.min(250, t - last);
        while (acc >= stepMs(g)) {
          acc -= stepMs(g);
          if (!step(g)) {
            setStatus('over');
            setBest((b) => {
              if (g.score <= b) return b;
              localStorage.setItem(BEST_KEY, String(g.score));
              return g.score;
            });
            break;
          }
          setScore(g.score);
        }
      } else {
        acc = 0;
      }
      last = t;
      if (canvasRef.current) draw(canvasRef.current, g, t);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const start = useCallback(() => {
    game.current = newGame();
    setScore(0);
    setStatus('playing');
  }, []);

  function onKey(e: RKeyboardEvent) {
    const dir = DIRS[e.key];
    if (dir) {
      e.preventDefault();
      if (status === 'ready' || status === 'over') start();
      else if (status === 'paused') setStatus('playing');
      const g = game.current;
      const prev = g.queued.at(-1) ?? g.dir;
      // Ignore reversing onto yourself and repeats; buffer up to two quick turns.
      if (status !== 'ready' && status !== 'over' && g.queued.length < 2 && !(dir.x === -prev.x && dir.y === -prev.y) && !eq(dir, prev)) {
        g.queued.push(dir);
      }
      return;
    }
    if (e.key === ' ' || e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      if (status === 'playing') setStatus('paused');
      else if (status === 'paused') setStatus('playing');
      else start();
    } else if (e.key === 'Enter' && (status === 'ready' || status === 'over')) {
      e.preventDefault();
      start();
    }
  }

  return (
    <div className="comet-app" ref={rootRef} tabIndex={0} onKeyDown={onKey} onPointerDown={() => rootRef.current?.focus()}>
      <div className="comet-hud">
        <span>SCORE <strong>{score}</strong></span>
        <span>BEST <strong>{best}</strong></span>
        <span className="comet-help">Arrows/WASD steer · Space pause</span>
      </div>
      <div className="comet-stage">
        <canvas ref={canvasRef} />
        {status !== 'playing' && (
          <div className="comet-overlay">
            {status === 'ready' && <><h2>COMET</h2><p>Sweep up stardust. Novas are worth five.<br />Don’t cross your own tail.</p><button className="cos-btn" onClick={start}>Start</button></>}
            {status === 'paused' && <><h2>PAUSED</h2><button className="cos-btn" onClick={() => setStatus('playing')}>Resume</button></>}
            {status === 'over' && <><h2>TAIL CROSSED</h2><p>Score {score}{score > 0 && score >= best ? ' · new best' : ''}</p><button className="cos-btn" onClick={start}>Play again</button></>}
          </div>
        )}
      </div>
    </div>
  );
}
