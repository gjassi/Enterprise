import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTOMATON_MAX_SIDE, AUTOMATON_PATTERNS, cloneGrid, cycleLimit, decodeRle, encodeRle, findCycle, makeGrid, parseRule, population,
  resizeGrid, ruleToString, soup, stamp, stepGrid, type CensusEconomy, type Grid, type Rule, type Topology,
} from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { GridCanvas } from './GridCanvas';
import { CensusPanel, type Analysis } from './CensusPanel';
import { CODED_VARS, compileRule } from './codedRule';
import './automaton.css';

/*
 * Automaton sandbox (dev tool): write a rule, paint or load a start pattern,
 * run it, and see what a census on that plot would pay. Generation 0 is the
 * start pattern: painting always edits the start (and rewinds to it), so the
 * census analysis always describes what you see at generation 0.
 * Everything is saved on this browser (localStorage, automaton:draft).
 */

interface Draft {
  ruleText: string;
  useCoded: boolean;
  coded: string;
  topology: Topology;
  w: number;
  h: number;
  /** The start pattern's cells as 0/1 characters, row by row. */
  start: string;
  economy: CensusEconomy;
  cellPx: number;
  density: number;
  seed: number;
}

const DRAFT_KEY = 'automaton:draft';
const MAX_GEN = 4000;
const SPEEDS = [
  { label: '1×', gens: 1, ms: 120 },
  { label: '10×', gens: 1, ms: 30 },
  { label: 'MAX', gens: 12, ms: 30 },
] as const;
const ZOOMS = [3, 5, 8, 12, 16];

const DEFAULT_DRAFT: Draft = {
  ruleText: 'B3/S23', useCoded: false, coded: 'alive ? n === 2 || n === 3 : n === 3', topology: 'torus', w: 48, h: 48, start: '',
  economy: { interval: 6, offset: 0, payPerCell: 0.01, rentPerTick: 0.2, ticksPerHour: 60 }, cellPx: 8, density: 0.3, seed: 1,
};

function loadDraft(): { draft: Draft; grid: Grid } {
  let d = DEFAULT_DRAFT;
  try { d = { ...DEFAULT_DRAFT, ...JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') }; } catch { /* use defaults */ }
  const grid = makeGrid(d.w, d.h);
  if (d.start.length === grid.cells.length) for (let i = 0; i < grid.cells.length; i++) grid.cells[i] = d.start.charCodeAt(i) === 49 ? 1 : 0;
  else grid.cells.set(stamp(grid, decodeRle(AUTOMATON_PATTERNS.find((p) => p.name.startsWith('Pulsar'))!.rle)!.grid).cells);
  return { draft: { ...d, w: grid.w, h: grid.h }, grid };
}

export function AutomatonApp({ active }: AppProps) {
  const [{ draft: initial, grid: initialGrid }] = useState(loadDraft);
  const [d, setD] = useState<Draft>(initial);
  const [start, setStart] = useState<Grid>(initialGrid);
  const cur = useRef<Grid>(cloneGrid(initialGrid));
  const spare = useRef<Grid>(makeGrid(initialGrid.w, initialGrid.h));
  const [gen, setGen] = useState(0);
  const [version, setVersion] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [runN, setRunN] = useState(100);
  const [runError, setRunError] = useState('');
  const [rle, setRle] = useState('');
  const [rleNote, setRleNote] = useState('');
  const [pick, setPick] = useState(0);

  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  // The rule in force: a parsed Life-like rule, or a compiled expression.
  const lifeRule = useMemo(() => parseRule(d.ruleText), [d.ruleText]);
  const coded = useMemo(() => (d.useCoded ? compileRule(d.coded) : null), [d.useCoded, d.coded]);
  const rule: Rule | null = d.useCoded ? (coded && 'fn' in coded ? coded.fn : null) : lifeRule;
  const ruleError = d.useCoded ? (coded && 'error' in coded ? coded.error : '') : lifeRule ? '' : 'Write the rule as B…/S…, e.g. B3/S23.';

  // Save the draft (the start pattern included) whenever it changes.
  useEffect(() => {
    const t = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, start: Array.from(start.cells).join('') })); } catch { /* full */ }
    }, 300);
    return () => clearTimeout(t);
  }, [d, start]);

  /** Make g the new generation 0. */
  const setGrid = (g: Grid) => {
    setPlaying(false);
    setStart(g);
    cur.current = cloneGrid(g);
    spare.current = makeGrid(g.w, g.h);
    setGen(0);
    setRunError('');
    setVersion((v) => v + 1);
    if (g.w !== d.w || g.h !== d.h) patch({ w: g.w, h: g.h });
  };
  const rewind = () => setGrid(start);

  /** Advance n generations from the current one. Returns false if the rule threw. */
  const advance = (n: number) => {
    if (!rule) return false;
    try {
      let g = cur.current, s = spare.current;
      for (let i = 0; i < n; i++) { const next = stepGrid(g, rule, d.topology, gen + i, s); s = g; g = next; }
      cur.current = g; spare.current = s;
      setGen((x) => x + n);
      setVersion((v) => v + 1);
      return true;
    } catch (e) {
      setPlaying(false);
      setRunError(`Rule failed at generation ${gen}: ${(e as Error).message}`);
      return false;
    }
  };

  // Play: a timer that advances while the window is visible. Re-armed each generation so `gen` is fresh.
  useEffect(() => {
    if (!playing || !active || !rule) return;
    const { gens, ms } = SPEEDS[speed]!;
    const t = setTimeout(() => advance(gens), ms);
    return () => clearTimeout(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Analyse the start pattern whenever it, the rule or the edges change (debounced; it can take a moment).
  const [analysis, setAnalysis] = useState<Analysis>({ state: 'pending' });
  useEffect(() => {
    if (!rule) { setAnalysis({ state: 'error', message: 'Fix the rule to analyse the plot.' }); return; }
    setAnalysis({ state: 'pending' });
    const t = setTimeout(() => {
      try {
        const cycle = findCycle(start, rule, d.topology, MAX_GEN);
        setAnalysis(cycle ? { state: 'done', cycle } : { state: 'none', maxGen: cycleLimit(start, MAX_GEN) });
      } catch (e) {
        setAnalysis({ state: 'error', message: `The rule failed: ${(e as Error).message}` });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [start, rule, d.topology]);

  // Painting edits the start pattern: rewind to it first if we've run ahead.
  const paintBase = useRef<Grid | null>(null);
  const onPaint = (cells: { x: number; y: number }[], alive: boolean, done: boolean) => {
    if (!paintBase.current) {
      setPlaying(false);
      paintBase.current = cloneGrid(start);
      cur.current = paintBase.current;
      setGen(0);
    }
    const g = paintBase.current;
    for (const c of cells) g.cells[c.y * g.w + c.x] = alive ? 1 : 0;
    setVersion((v) => v + 1);
    if (done) { paintBase.current = null; setGrid(g); }
  };

  const toggleRuleBit = (kind: 'birth' | 'survive', n: number) => {
    const r = lifeRule ?? parseRule('B/S')!;
    const next = { ...r, [kind]: r[kind].map((v, i) => (i === n ? !v : v)) };
    patch({ ruleText: ruleToString(next) });
  };

  const importRle = () => {
    const parsed = decodeRle(rle);
    if (!parsed) { setRleNote('That isn’t RLE the sandbox can read.'); return; }
    const p = parsed.grid;
    const base = p.w > start.w || p.h > start.h ? makeGrid(Math.max(start.w, p.w + 4), Math.max(start.h, p.h + 4)) : makeGrid(start.w, start.h);
    setGrid(stamp(base, p));
    if (parsed.rule) patch({ ruleText: ruleToString(parsed.rule), useCoded: false });
    setRleNote(`Placed ${population(p)} cells${parsed.rule ? ` with rule ${ruleToString(parsed.rule)}` : ''}.`);
  };

  const g = cur.current;
  return (
    <div className="am-app">
      <aside className="am-side">
        <h3>RULE</h3>
        <div className="am-seg" role="group" aria-label="Rule kind">
          <button className={!d.useCoded ? 'on' : ''} onClick={() => patch({ useCoded: false })}>LIFE-LIKE</button>
          <button className={d.useCoded ? 'on' : ''} onClick={() => patch({ useCoded: true })}>CODED</button>
        </div>
        {!d.useCoded ? (
          <>
            <input className="am-rule" value={d.ruleText} spellCheck={false} aria-label="Rule" onChange={(e) => patch({ ruleText: e.target.value })} />
            <table className="am-table" aria-label="Rule table">
              <thead><tr><th />{Array.from({ length: 9 }, (_, n) => <th key={n}>{n}</th>)}</tr></thead>
              <tbody>
                {(['birth', 'survive'] as const).map((kind) => (
                  <tr key={kind}>
                    <th title={kind === 'birth' ? 'A dead cell with this many live neighbours is born' : 'A live cell with this many live neighbours survives'}>{kind === 'birth' ? 'B' : 'S'}</th>
                    {Array.from({ length: 9 }, (_, n) => (
                      <td key={n}><button className={lifeRule?.[kind][n] ? 'on' : ''} aria-label={`${kind} on ${n}`} onClick={() => toggleRuleBit(kind, n)} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <>
            <textarea className="am-code" rows={4} spellCheck={false} value={d.coded} aria-label="Coded rule" onChange={(e) => patch({ coded: e.target.value })} />
            <p className="am-dim am-small">Returns true for a live cell next generation. In scope: {CODED_VARS}. Dev only: runs in this browser.</p>
          </>
        )}
        {ruleError && <p className="am-fault">{ruleError}</p>}
        {d.useCoded && /\bt\b/.test(d.coded) && <p className="am-small" style={{ color: 'var(--term-warn)' }}>This rule reads t, so a repeated grid needn’t repeat its future: the census analysis assumes it does.</p>}
        <div className="am-seg" role="group" aria-label="Edges">
          <button className={d.topology === 'torus' ? 'on' : ''} onClick={() => patch({ topology: 'torus' })}>TORUS</button>
          <button className={d.topology === 'bounded' ? 'on' : ''} onClick={() => patch({ topology: 'bounded' })}>BOUNDED</button>
        </div>

        <h3>PLOT</h3>
        <div className="am-row">
          <label className="am-field"><span>W</span><SizeInput value={d.w} onCommit={(w) => setGrid(resizeGrid(start, w, d.h))} /></label>
          <label className="am-field"><span>H</span><SizeInput value={d.h} onCommit={(h) => setGrid(resizeGrid(start, d.w, h))} /></label>
          <button className="am-btn" onClick={() => setGrid(makeGrid(start.w, start.h))}>CLEAR</button>
        </div>

        <h3>PATTERNS</h3>
        <div className="am-row">
          <select value={pick} onChange={(e) => setPick(Number(e.target.value))} aria-label="Pattern">
            {AUTOMATON_PATTERNS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
          </select>
          <button className="am-btn" title="Place it in the middle of the plot" onClick={() => setGrid(stamp(start, decodeRle(AUTOMATON_PATTERNS[pick]!.rle)!.grid))}>PLACE</button>
        </div>
        <div className="am-row">
          <label className="am-field"><span>Density</span>
            <input type="number" min={0} max={1} step={0.05} value={d.density} onChange={(e) => patch({ density: Math.min(1, Math.max(0, Number(e.target.value) || 0)) })} />
          </label>
          <label className="am-field"><span>Seed</span>
            <input type="number" min={0} step={1} value={d.seed} onChange={(e) => patch({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          </label>
        </div>
        <div className="am-row">
          <button className="am-btn" onClick={() => setGrid(soup(start.w, start.h, d.density, d.seed))}>SOUP</button>
          <button className="am-btn" title="New seed, then soup" onClick={() => { const seed = (d.seed + 1) % 1e9; patch({ seed }); setGrid(soup(start.w, start.h, d.density, seed)); }}>NEXT SEED</button>
        </div>

        <h3>RLE</h3>
        <textarea className="am-code" rows={4} spellCheck={false} value={rle} placeholder="Paste RLE, or Export" aria-label="RLE" onChange={(e) => setRle(e.target.value)} />
        <div className="am-row">
          <button className="am-btn" onClick={importRle} disabled={!rle.trim()}>IMPORT</button>
          <button className="am-btn" onClick={() => { setRle(encodeRle(start, d.useCoded ? undefined : lifeRule ?? undefined)); setRleNote('The start pattern, trimmed to its live cells.'); }}>EXPORT</button>
        </div>
        {rleNote && <p className="am-dim am-small">{rleNote}</p>}
      </aside>

      <section className="am-stage">
        <div className="am-toolbar">
          <button className="am-btn" onClick={() => advance(1)} disabled={!rule}>STEP</button>
          <button className="am-btn" onClick={() => setPlaying((p) => !p)} disabled={!rule}>{playing ? 'PAUSE' : 'PLAY'}</button>
          <span className="am-runn">
            <button className="am-btn" onClick={() => { setPlaying(false); advance(runN); }} disabled={!rule}>RUN</button>
            <input type="number" min={1} max={100000} value={runN} aria-label="Generations to run" onChange={(e) => setRunN(Math.max(1, Math.min(100_000, Math.floor(Number(e.target.value) || 1))))} />
          </span>
          <button className="am-btn" onClick={rewind} disabled={gen === 0}>REWIND</button>
          <span className="am-seg" role="group" aria-label="Speed">
            {SPEEDS.map((s, i) => <button key={s.label} className={i === speed ? 'on' : ''} onClick={() => setSpeed(i)}>{s.label}</button>)}
          </span>
          <span className="am-seg" role="group" aria-label="Zoom">
            {ZOOMS.map((z) => <button key={z} className={z === d.cellPx ? 'on' : ''} onClick={() => patch({ cellPx: z })}>{z}</button>)}
          </span>
        </div>
        <div className="am-readout">
          <span className={`am-lamp ${playing ? 'running' : ''}`}>{playing ? 'RUNNING' : gen === 0 ? 'START' : 'PAUSED'}</span>
          <span>GEN <strong>{gen.toLocaleString('en-US')}</strong></span>
          <span>LIVE <strong>{population(g).toLocaleString('en-US')}</strong></span>
          <span>{g.w}×{g.h} · {d.topology.toUpperCase()} · {d.useCoded ? 'CODED' : lifeRule ? ruleToString(lifeRule) : '—'}</span>
        </div>
        {runError && <p className="am-fault">{runError}</p>}
        <div className="am-canvas-wrap">
          <GridCanvas grid={g} version={version} cellPx={d.cellPx} onPaint={onPaint} />
        </div>
        <p className="am-dim am-small">Drag to paint the start pattern (generation 0). Painting rewinds to it.</p>
      </section>

      <aside className="am-side am-right">
        <CensusPanel analysis={analysis} economy={d.economy} onEconomy={(economy) => patch({ economy })} />
      </aside>
    </div>
  );
}

/** A size box that applies on Enter or blur, so typing "48" doesn't resize to 4 first. */
function SizeInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Math.max(4, Math.min(AUTOMATON_MAX_SIDE, Math.floor(Number(text)) || value));
    setText(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <input
      type="number" min={4} max={AUTOMATON_MAX_SIDE} value={text} onChange={(e) => setText(e.target.value)}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
}
