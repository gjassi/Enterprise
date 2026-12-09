import type { CellContext, CellFn } from '@enterprise/shared';

/**
 * Coded rules: a JavaScript expression evaluated per cell. Dev tool only:
 * compiled with new Function in this browser, never sent to the server, and
 * never offered to players (see docs/tools/automaton-sandbox.md).
 *
 * In scope: alive (boolean), n (live neighbours), x, y, t (generation),
 * and each neighbour as 0/1: nw nn ne ee se ss sw ww.
 */
export const CODED_VARS = 'alive, n, x, y, t, nw nn ne ee se ss sw ww';

export function compileRule(src: string): { fn: CellFn } | { error: string } {
  if (!src.trim()) return { error: 'Write an expression, e.g. alive ? n === 2 || n === 3 : n === 3' };
  let fn: CellFn;
  try {
    const body = `const { alive, n, x, y, t, nb } = c; const [nw, nn, ne, ee, se, ss, sw, ww] = nb; return !!(${src}\n);`;
    fn = new Function('c', body) as CellFn;
  } catch (e) {
    return { error: (e as Error).message };
  }
  // Try it on a few cells so a typo surfaces now, not mid-run.
  const probe: CellContext[] = [
    { alive: true, n: 3, x: 0, y: 0, t: 0, nb: [1, 1, 1, 0, 0, 0, 0, 0] },
    { alive: false, n: 0, x: 5, y: 7, t: 9, nb: [0, 0, 0, 0, 0, 0, 0, 0] },
  ];
  try { for (const c of probe) fn(c); } catch (e) { return { error: (e as Error).message }; }
  return { fn };
}
