import { useCallback, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import {
  CC_UNITS, NEBULA_SYMBOLS, NEBULA_SYMBOL_NAMES, formatCC,
  type NebulaInfo, type NebulaSpin, type NebulaSymbol,
} from '@enterprise/shared';
import { refreshWallet } from '../wallet/store';
import { SymbolIcon } from './symbols';
import './nebula.css';

/*
 * Lucky Nebula slots. The server decides each spin; the reels only act it out.
 * Spin starts the reels at once, the request runs meanwhile, and the reels
 * stop left to right on the result once it's back.
 */

const CYCLE_MS = 70;
const MIN_SPIN_MS = 650;
const STOP_GAP_MS = 330;

type Column = [NebulaSymbol, NebulaSymbol, NebulaSymbol]; // above, line, below
const rndSym = () => NEBULA_SYMBOLS[Math.floor(Math.random() * NEBULA_SYMBOLS.length)]!;
const column = (line: NebulaSymbol = rndSym()): Column => [rndSym(), line, rndSym()];

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data as T;
}

const oneIn = (p: number) => (p > 0 ? `1 in ${Math.round(1 / p).toLocaleString('en-US')}` : '—');

export function SlotsGame({ active, focused, onBack }: { active: boolean; focused: boolean; onBack: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<NebulaInfo | null>(null);
  const [error, setError] = useState('');
  const [bet, setBet] = useState(1);
  const [cols, setCols] = useState<Column[]>(() => [column('nebula'), column('nebula'), column('nebula')]);
  const [spinning, setSpinning] = useState<boolean[]>([false, false, false]);
  const [result, setResult] = useState<NebulaSpin | null>(null);
  const [shownWin, setShownWin] = useState(0);
  const [session, setSession] = useState({ spins: 0, net: 0 });
  const [showOdds, setShowOdds] = useState(false);
  const busy = spinning.some(Boolean);

  const load = useCallback(() => call<NebulaInfo>('/api/nebula').then((i) => { setInfo(i); setError(''); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { if (active) load(); }, [active, load]);
  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);

  // Spinning reels flicker through random symbols.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => {
      setCols((c) => c.map((col, i) => (spinning[i] ? column() : col)));
    }, CYCLE_MS);
    return () => clearInterval(t);
  }, [busy, spinning]);

  // Count a win up from zero.
  useEffect(() => {
    if (!result || result.multiplier === 0) return setShownWin(0);
    const target = result.bet * result.multiplier;
    const started = performance.now();
    const dur = Math.min(1500, 300 + target * 6);
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - started) / dur);
      setShownWin(Math.round(target * p));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result]);

  async function spin() {
    if (busy || !info || info.balance === null) return;
    // The spin button disables itself while spinning, which drops focus: keep keys coming here.
    rootRef.current?.focus({ preventScroll: true });
    setError('');
    setResult(null);
    setSpinning([true, true, true]);
    const started = performance.now();
    let s: NebulaSpin;
    try {
      s = await call<NebulaSpin>('/api/nebula/spin', { bet });
    } catch (e) {
      setSpinning([false, false, false]);
      setError((e as Error).message);
      load();
      return;
    }
    await new Promise((r) => setTimeout(r, Math.max(0, MIN_SPIN_MS - (performance.now() - started))));
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, STOP_GAP_MS));
      setCols((c) => c.map((col, j) => (j === i ? column(s.reels[i]) : col)));
      setSpinning((sp) => sp.map((v, j) => (j === i ? false : v)));
    }
    setResult(s);
    setInfo((cur) => (cur ? { ...cur, balance: s.balance } : cur));
    setSession((x) => ({ spins: x.spins + 1, net: x.net + s.net }));
    refreshWallet();
  }

  function onKey(e: RKeyboardEvent) {
    if (e.key === ' ' || e.key === 'Enter') {
      if ((e.target as HTMLElement).tagName === 'BUTTON' && e.key === 'Enter') return;
      e.preventDefault();
      spin();
    }
  }

  const balance = info?.balance ?? null;
  const win = result && result.multiplier > 0;

  return (
    <div className="ln-app" ref={rootRef} tabIndex={0} onKeyDown={onKey}>
      <button className="lnc-back" onClick={onBack} disabled={busy}>‹ Casino</button>
      <div className="ln-title">LUCKY <span>NEBULA</span></div>

      {info && balance === null ? (
        <div className="ln-closed">
          <p>Lucky Nebula plays with CosmoCoin.</p>
          <p>Install CosmoBank from CosmoStore and open an account to play.</p>
          <button className="ln-btn" onClick={load}>Check again</button>
        </div>
      ) : (
        <>
          <div className={`ln-cabinet${win ? ' win' : ''}`}>
            {cols.map((col, i) => (
              <div key={i} className={`ln-reel${spinning[i] ? ' spinning' : ''}`}>
                {col.map((s, r) => <div key={r} className={`ln-cell${r === 1 ? ' line' : ''}`}><SymbolIcon s={s} /></div>)}
              </div>
            ))}
            <div className="ln-payline" aria-hidden="true" />
          </div>

          <div className="ln-readout" aria-live="polite">
            {busy ? <span className="ln-dim">Spinning…</span>
              : win ? <span className="ln-win">WIN {formatCC(shownWin * CC_UNITS)} · {NEBULA_SYMBOL_NAMES[result.reels[0]]} ×3 pays {result.multiplier}×</span>
              : result ? <span className="ln-dim">No win. {formatCC(result.bet * CC_UNITS)} bet.</span>
              : <span className="ln-dim">Three of a kind on the line wins.</span>}
          </div>

          <div className="ln-controls">
            <div className="ln-bal">
              <span>Balance</span>
              <strong>{balance === null ? '…' : formatCC(balance)}</strong>
            </div>
            <div className="ln-chips" role="radiogroup" aria-label="Bet">
              {(info?.chips ?? [1, 5, 10, 25]).map((c) => (
                <button key={c} role="radio" aria-checked={bet === c} className={`ln-chip${bet === c ? ' on' : ''}`}
                  disabled={busy} onClick={() => setBet(c)}>{c}</button>
              ))}
            </div>
            <button className="ln-spin" disabled={busy || balance === null || balance < bet * CC_UNITS} onClick={spin}>
              {balance !== null && balance < bet * CC_UNITS && !busy ? 'Not enough CC' : 'SPIN'}
            </button>
          </div>

          {error && <p className="ln-error">{error}</p>}

          <div className="ln-foot">
            <span>This session: {session.spins} spin{session.spins === 1 ? '' : 's'}, {formatCC(session.net, { signed: true })}</span>
            <button className="ln-link" onClick={() => setShowOdds((v) => !v)}>{showOdds ? 'Hide odds' : 'Odds & payouts'}</button>
          </div>

          {showOdds && info && (
            <table className="ln-odds">
              <thead><tr><th>Line</th><th>Pays</th><th>Chance</th></tr></thead>
              <tbody>
                {info.lines.map((l) => (
                  <tr key={l.symbol}>
                    <td><span className="ln-mini">{[0, 1, 2].map((k) => <SymbolIcon key={k} s={l.symbol} />)}</span>{NEBULA_SYMBOL_NAMES[l.symbol]}</td>
                    <td>{l.multiplier}×</td>
                    <td>{oneIn(l.chance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={3}>
                  Any win: {oneIn(info.lines.reduce((s, l) => s + l.chance, 0))}. Expected return {(info.rtp * 100).toFixed(1)}%
                  {info.edge === 0 ? ' (fair: no house edge).' : ` (house edge ${(info.edge * 100).toFixed(1)}%).`}
                </td></tr>
              </tfoot>
            </table>
          )}
        </>
      )}
    </div>
  );
}
