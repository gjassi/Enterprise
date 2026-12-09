import { useEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import {
  CALC_TAPE_MAX, calcFormat, calcInitial, calcPretty, calcPreview, calcReduce, type CalcAction, type CalcTapeEntry,
} from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import './calculator.css';

/*
 * Calculator: type an expression with the keypad or the keyboard, Enter to
 * evaluate. Results go on a tape (kept on this browser); click one to use it.
 * Evaluation, formatting and every input rule are in shared/calc.ts
 * (calcReduce), so this file only draws and maps keys.
 */

const TAPE_KEY = 'calculator:tape';
const loadTape = (): CalcTapeEntry[] => {
  try {
    const v = JSON.parse(localStorage.getItem(TAPE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => typeof e?.expr === 'string' && Number.isFinite(e?.value)).slice(0, CALC_TAPE_MAX) : [];
  } catch { return []; }
};

/** Keypad, row by row; `id` is the key it sends. */
type Pad = { id: string; label: string; kind: 'num' | 'op' | 'fn' | 'eq'; wide?: boolean; title?: string };
const PAD: Pad[] = [
  { id: 'clear', label: 'C', kind: 'fn', title: 'Clear (Esc)' },
  { id: 'back', label: '⌫', kind: 'fn', title: 'Delete (Backspace)' },
  { id: '(', label: '(', kind: 'fn' },
  { id: ')', label: ')', kind: 'fn' },
  { id: '/', label: '÷', kind: 'op', title: 'Divide (/)' },
  { id: '7', label: '7', kind: 'num' }, { id: '8', label: '8', kind: 'num' }, { id: '9', label: '9', kind: 'num' },
  { id: '^', label: 'xʸ', kind: 'fn', title: 'Power (^)' },
  { id: '*', label: '×', kind: 'op', title: 'Multiply (* or x)' },
  { id: '4', label: '4', kind: 'num' }, { id: '5', label: '5', kind: 'num' }, { id: '6', label: '6', kind: 'num' },
  { id: '%', label: '%', kind: 'fn', title: 'Percent (%)' },
  { id: '-', label: '−', kind: 'op', title: 'Subtract (-)' },
  { id: '1', label: '1', kind: 'num' }, { id: '2', label: '2', kind: 'num' }, { id: '3', label: '3', kind: 'num' },
  { id: 'ans', label: 'Ans', kind: 'fn', title: 'Previous result (A)' },
  { id: '+', label: '+', kind: 'op', title: 'Add (+)' },
  { id: 'neg', label: '±', kind: 'num', title: 'Change sign (N)' },
  { id: '0', label: '0', kind: 'num' },
  { id: '.', label: '.', kind: 'num' },
  { id: '=', label: '=', kind: 'eq', wide: true, title: 'Equals (Enter)' },
];

/** Keyboard key → keypad id. Numpad keys report the same e.key values. */
function keyId(key: string): string | null {
  if (/^[0-9.()+\-*/^%]$/.test(key)) return key;
  switch (key) {
    case ',': return '.';
    case 'x': case 'X': return '*';
    case 'Enter': case '=': return '=';
    case 'Backspace': return 'back';
    case 'Escape': case 'Delete': return 'clear';
    case 'a': case 'A': return 'ans';
    case 'n': case 'N': return 'neg';
    default: return null;
  }
}

export function CalculatorApp({ focused }: AppProps) {
  const [s, dispatch] = useReducer(calcReduce, undefined, () => calcInitial(loadTape()));
  const [flash, setFlash] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);
  useEffect(() => { try { localStorage.setItem(TAPE_KEY, JSON.stringify(s.tape)); } catch { /* full or blocked */ } }, [s.tape]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 110);
    return () => clearTimeout(t);
  }, [flash]);

  const act = (a: CalcAction) => { dispatch(a); if (a.type === 'key') setFlash(a.id); };
  const refocus = () => rootRef.current?.focus({ preventScroll: true });

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey) return;
    if (e.metaKey || e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === 'c' && !window.getSelection()?.toString()) {
        e.preventDefault();
        navigator.clipboard?.writeText(s.fresh ? String(s.tape[0]?.value ?? '') : s.expr).catch(() => {});
      } else if (k === 'v') {
        e.preventDefault();
        navigator.clipboard?.readText().then((text) => dispatch({ type: 'paste', text })).catch(() => {});
      }
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      dispatch({ type: 'recall', dir: e.key === 'ArrowUp' ? 1 : -1 });
      return;
    }
    const id = keyId(e.key);
    if (id) { e.preventDefault(); act({ type: 'key', id }); }
  }

  const preview = calcPreview(s);
  const shown = s.fresh ? calcFormat(s.tape[0]!.value) : calcPretty(s.expr) || '0';

  return (
    <div className="calc-app" ref={rootRef} tabIndex={0} onKeyDown={onKey}>
      <div className="calc-body">
        <div className="calc-main">
          <div className={`calc-display ${s.error ? 'calc-has-error' : ''}`} aria-live="polite">
            <div className="calc-sub">
              {s.error || (s.fresh ? `${calcPretty(s.tape[0]!.expr)} =` : preview ? `= ${preview}` : ' ')}
            </div>
            <div className="calc-line" title={shown}>
              {shown}
              {!s.fresh && focused && <span className="calc-caret" />}
            </div>
          </div>
          <div className="calc-pad">
            {PAD.map((b) => (
              <button
                key={b.id} type="button" tabIndex={-1} title={b.title}
                className={`calc-key calc-${b.kind} ${b.wide ? 'calc-wide' : ''} ${flash === b.id ? 'calc-pressed' : ''}`}
                onClick={() => { act({ type: 'key', id: b.id }); refocus(); }}
              >{b.label}</button>
            ))}
          </div>
        </div>
        <aside className="calc-tape" aria-label="Tape">
          <div className="calc-tape-head">
            <span>TAPE</span>
            {s.tape.length > 0 && <button type="button" tabIndex={-1} onClick={() => { dispatch({ type: 'clearTape' }); refocus(); }}>Clear</button>}
          </div>
          {s.tape.length === 0 && <p className="calc-dim">Results appear here. Click one to use it.</p>}
          <ol>
            {s.tape.map((t, i) => (
              <li key={s.tape.length - i}>
                <button type="button" tabIndex={-1} title="Use this result" onClick={() => { dispatch({ type: 'pick', index: i }); refocus(); }}>
                  <span className="calc-dim">{calcPretty(t.expr)} =</span>
                  <strong>{calcFormat(t.value)}</strong>
                </button>
              </li>
            ))}
          </ol>
          <p className="calc-keys calc-dim">Enter =, Esc clear, ⌫ delete, x ×, A Ans, N ±, ↑↓ recall, ⌘C / ⌘V copy and paste.</p>
        </aside>
      </div>
    </div>
  );
}
