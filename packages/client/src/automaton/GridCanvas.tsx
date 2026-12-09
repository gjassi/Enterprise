import { useEffect, useRef } from 'react';
import type { Grid } from '@enterprise/shared';

/*
 * The plot: live cells drawn on a canvas in the theme's terminal colours.
 * Drag to paint: starting on a dead cell paints life, on a live one erases.
 * The grid passed in is only read; edits come back through onPaint.
 */

interface Props {
  grid: Grid;
  /** Bumps whenever the grid's cells change in place (the simulation reuses buffers). */
  version: number;
  cellPx: number;
  onPaint: (cells: { x: number; y: number }[], alive: boolean, done: boolean) => void;
}

export function GridCanvas({ grid, version, cellPx, onPaint }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ alive: boolean; x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const W = grid.w * cellPx, H = grid.h * cellPx;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(canvas);
    ctx.fillStyle = css.getPropertyValue('--term-bg').trim() || '#000';
    ctx.fillRect(0, 0, W, H);
    if (cellPx >= 6) {
      ctx.strokeStyle = css.getPropertyValue('--term-faint').trim() || '#123';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= grid.w; x++) { ctx.moveTo(x * cellPx + 0.5, 0); ctx.lineTo(x * cellPx + 0.5, H); }
      for (let y = 0; y <= grid.h; y++) { ctx.moveTo(0, y * cellPx + 0.5); ctx.lineTo(W, y * cellPx + 0.5); }
      ctx.stroke();
    }
    ctx.fillStyle = css.getPropertyValue('--term-fg').trim() || '#3f6';
    const inset = cellPx >= 6 ? 1 : 0;
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
      if (grid.cells[y * grid.w + x]) ctx.fillRect(x * cellPx + inset, y * cellPx + inset, cellPx - inset, cellPx - inset);
    }
  }, [grid, version, cellPx]);

  const cellAt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * grid.w);
    const y = Math.floor(((e.clientY - r.top) / r.height) * grid.h);
    return x >= 0 && y >= 0 && x < grid.w && y < grid.h ? { x, y } : null;
  };

  return (
    <canvas
      ref={ref} className="am-canvas" aria-label="Automaton grid: drag to paint cells"
      onPointerDown={(e) => {
        const c = cellAt(e);
        if (!c || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const alive = !grid.cells[c.y * grid.w + c.x];
        drag.current = { alive, x: c.x, y: c.y };
        onPaint([c], alive, false);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        const c = d && cellAt(e);
        if (!d || !c || (c.x === d.x && c.y === d.y)) return;
        // Pointer events skip cells on a fast drag: fill the line between them.
        onPaint(lineCells(d.x, d.y, c.x, c.y).slice(1), d.alive, false);
        d.x = c.x; d.y = c.y;
      }}
      onPointerUp={() => { if (drag.current) { onPaint([], drag.current.alive, true); drag.current = null; } }}
      onPointerCancel={() => { if (drag.current) { onPaint([], drag.current.alive, true); drag.current = null; } }}
    />
  );
}

/** Cells on the line from (x0, y0) to (x1, y1), both ends included (Bresenham). */
function lineCells(x0: number, y0: number, x1: number, y1: number) {
  const out: { x: number; y: number }[] = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (;;) {
    out.push({ x, y });
    if (x === x1 && y === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}
