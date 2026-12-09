import { useEffect, useState } from 'react';
import type { AppProps } from '../os/appDef';
import './static.css';

/*
 * Static: clear a screen of static without touching a dead pixel. Click to
 * clear a cell (numbers count dead pixels next to it), right-click to mark
 * one. Clicking a cleared number whose marks are all placed clears its
 * neighbours. The first click is always safe.
 */

const LEVELS = {
  small: { cols: 9, rows: 9, dead: 10, label: 'Small' },
  medium: { cols: 16, rows: 12, dead: 32, label: 'Medium' },
  large: { cols: 24, rows: 14, dead: 66, label: 'Large' },
} as const;
type Level = keyof typeof LEVELS;
type Status = 'ready' | 'playing' | 'won' | 'lost';

interface Cell { dead: boolean; near: number; open: boolean; marked: boolean }
interface Board { level: Level; cells: Cell[]; status: Status; startedAt: number; endedAt: number; hit: number }

const BEST_KEY = 'cos9.static.best';

function blank(level: Level): Board {
  const { cols, rows } = LEVELS[level];
  return {
    level, status: 'ready', startedAt: 0, endedAt: 0, hit: -1,
    cells: Array.from({ length: cols * rows }, () => ({ dead: false, near: 0, open: false, marked: false })),
  };
}

function neighbours(level: Level, i: number): number[] {
  const { cols, rows } = LEVELS[level];
  const x = i % cols, y = Math.floor(i / cols);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push(ny * cols + nx);
  }
  return out;
}

/** Lay dead pixels after the first click, keeping it and its neighbours clear. */
function seed(b: Board, safe: number) {
  const keep = new Set([safe, ...neighbours(b.level, safe)]);
  const spots = b.cells.map((_, i) => i).filter((i) => !keep.has(i));
  for (let n = 0; n < LEVELS[b.level].dead; n++) {
    const k = n + Math.floor(Math.random() * (spots.length - n));
    [spots[n], spots[k]] = [spots[k]!, spots[n]!];
    b.cells[spots[n]!]!.dead = true;
  }
  b.cells.forEach((c, i) => { c.near = neighbours(b.level, i).filter((j) => b.cells[j]!.dead).length; });
}

/** Open cells from i outward through blank (zero) cells. Returns false if a dead pixel was opened. */
function open(b: Board, i: number): boolean {
  const stack = [i];
  while (stack.length) {
    const j = stack.pop()!;
    const c = b.cells[j]!;
    if (c.open || c.marked) continue;
    c.open = true;
    if (c.dead) { b.hit = j; return false; }
    if (c.near === 0) stack.push(...neighbours(b.level, j));
  }
  return true;
}

function finish(b: Board, status: 'won' | 'lost') {
  b.status = status;
  b.endedAt = Date.now();
  if (status === 'lost') b.cells.forEach((c) => { if (c.dead && !c.marked) c.open = true; });
  else b.cells.forEach((c) => { if (c.dead) c.marked = true; });
}

function readBest(): Partial<Record<Level, number>> {
  try { return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
const secs = (ms: number) => Math.min(999, Math.floor(ms / 1000));

export function StaticApp({ active }: AppProps) {
  const [board, setBoard] = useState<Board>(() => blank('medium'));
  const [best, setBest] = useState(readBest);
  const [now, setNow] = useState(Date.now());
  const { cols, dead } = LEVELS[board.level];

  useEffect(() => {
    if (!active || board.status !== 'playing') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active, board.status]);

  /** Copy, change, and record a best time on a win. */
  function update(fn: (b: Board) => void) {
    setBoard((prev) => {
      if (prev.status === 'won' || prev.status === 'lost') return prev;
      const b: Board = { ...prev, cells: prev.cells.map((c) => ({ ...c })) };
      fn(b);
      if (b.status === 'playing' && b.cells.every((c) => c.dead || c.open)) {
        finish(b, 'won');
        const t = b.endedAt - b.startedAt;
        setBest((cur) => {
          if (cur[b.level] !== undefined && cur[b.level]! <= t) return cur;
          const next = { ...cur, [b.level]: t };
          localStorage.setItem(BEST_KEY, JSON.stringify(next));
          return next;
        });
      }
      return b;
    });
  }

  function reveal(i: number) {
    update((b) => {
      if (b.status === 'ready') { seed(b, i); b.status = 'playing'; b.startedAt = Date.now(); }
      const c = b.cells[i]!;
      if (c.marked) return;
      // Clicking a satisfied number clears everything around it.
      const targets = c.open && c.near > 0 && neighbours(b.level, i).filter((j) => b.cells[j]!.marked).length === c.near
        ? neighbours(b.level, i) : [i];
      for (const j of targets) if (!open(b, j)) return finish(b, 'lost');
    });
  }

  function mark(i: number) {
    update((b) => {
      const c = b.cells[i]!;
      if (b.status === 'playing' && !c.open) c.marked = !c.marked;
    });
  }

  const marks = board.cells.filter((c) => c.marked).length;
  const elapsed = board.status === 'playing' ? now - board.startedAt : board.status === 'ready' ? 0 : board.endedAt - board.startedAt;
  const face = board.status === 'won' ? 'CLEAR' : board.status === 'lost' ? 'NO SIGNAL' : board.status === 'playing' ? 'TUNING' : 'READY';
  const bestT = best[board.level];

  return (
    <div className="sx-app" onContextMenu={(e) => e.preventDefault()}>
      <div className="sx-bar">
        <div className="sx-seg" role="radiogroup" aria-label="Board size">
          {(Object.keys(LEVELS) as Level[]).map((l) => (
            <button key={l} role="radio" aria-checked={board.level === l} className={board.level === l ? 'active' : ''} onClick={() => setBoard(blank(l))}>
              {LEVELS[l].label}
            </button>
          ))}
        </div>
        <span className="sx-stat" title="Dead pixels left to mark">◼ {dead - marks}</span>
        <button className={`sx-face sx-${board.status}`} onClick={() => setBoard(blank(board.level))} title="New screen">{face}</button>
        <span className="sx-stat" title="Seconds">⏱ {secs(elapsed)}</span>
        <span className="sx-best">BEST {bestT === undefined ? '—' : `${secs(bestT)}s`}</span>
      </div>
      <div className="sx-stage">
        <div className="sx-grid" style={{ gridTemplateColumns: `repeat(${cols}, var(--sx-cell))` }}>
          {board.cells.map((c, i) => (
            <button
              key={i}
              className={`sx-cell ${c.open ? 'open' : ''} ${c.marked ? 'marked' : ''} ${c.dead && c.open ? 'dead' : ''} ${i === board.hit ? 'hit' : ''} n${c.open && !c.dead ? c.near : ''}`}
              onClick={() => reveal(i)}
              onContextMenu={(e) => { e.preventDefault(); mark(i); }}
              aria-label={c.open ? (c.dead ? 'dead pixel' : String(c.near)) : c.marked ? 'marked' : 'static'}
            >
              {c.open ? (c.dead ? '✕' : c.near || '') : c.marked ? '◼' : ''}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
