import { useCallback, useEffect, useState } from 'react';
import {
  CC_UNITS, HALTING_CASES, TALLY_REGS, formatCC, parseTally, tallyRun, GOLF_MAX_STEPS,
  type FilingResult, type GolfCase, type HaltingCase, type HaltingKind, type HaltingStatus,
} from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { call } from '../nebula/api';
import { refreshWallet } from '../wallet/store';
import { Sandbox } from './Sandbox';
import { Manual } from './Manual';
import './halting.css';

/*
 * Halting Bureau: a docket of cases on the left, the open case on top and the
 * TALLY-6 sandbox under it. Drafts are kept per case in localStorage; what's
 * been paid comes from the server (GET /api/halting).
 */

const KINDS: { kind: HaltingKind; label: string }[] = [
  { kind: 'trace', label: 'TRACE' },
  { kind: 'halt', label: 'HALT' },
  { kind: 'golf', label: 'GOLF' },
];

const draftKey = (id: string) => `halting:draft:${id}`;
const inputsKey = (id: string) => `halting:inputs:${id}`;
const loadJson = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
};
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };

const originalSource = (c: HaltingCase | null) => (c === null ? '; scratch paper\n' : c.kind === 'golf' ? c.stub : c.program);
const originalInputs = (c: HaltingCase | null): number[] => (c && c.kind !== 'golf' ? c.sample : c?.kind === 'golf' ? c.tests.at(-1)! : []);
const caseNo = (c: HaltingCase) => `0x${(HALTING_CASES.indexOf(c) + 1).toString(16).toUpperCase().padStart(2, '0')}`;

export function HaltingApp({ active }: AppProps) {
  const [status, setStatus] = useState<HaltingStatus | null>(null);
  const [error, setError] = useState('');
  /** null shows the manual. */
  const [openId, setOpenId] = useState<string | null>(null);
  const current = HALTING_CASES.find((c) => c.id === openId) ?? null;

  const [source, setSource] = useState(() => loadJson(draftKey('scratch'), originalSource(null)));
  const [inputs, setInputs] = useState<number[]>(() => loadJson(inputsKey('scratch'), []));
  const slot = current?.id ?? 'scratch';

  const open = (c: HaltingCase | null) => {
    setOpenId(c?.id ?? null);
    const id = c?.id ?? 'scratch';
    setSource(loadJson(draftKey(id), originalSource(c)));
    setInputs(loadJson(inputsKey(id), originalInputs(c)));
  };
  const editSource = (s: string) => { setSource(s); save(draftKey(slot), s); };
  const editInputs = (v: number[]) => { setInputs(v); save(inputsKey(slot), v); };

  const refresh = useCallback(() => call<HaltingStatus>('/api/halting').then(setStatus, (e: Error) => setError(e.message)), []);
  useEffect(() => { if (active) refresh(); }, [active, refresh]);

  return (
    <div className="hb-app">
      <header className="hb-head">
        <div className="hb-brand">HALTING BUREAU <span>· Department of Decidable Affairs</span></div>
        <div className="hb-bal">
          {status === null ? '…' : status.balance === null ? 'NO COSMOBANK ACCOUNT' : formatCC(status.balance)}
        </div>
      </header>

      <nav className="hb-docket" aria-label="Cases">
        <button className={`hb-item ${openId === null ? 'on' : ''}`} onClick={() => open(null)}>
          <span className="hb-mark">≡</span><span className="hb-name">Operator’s manual</span>
        </button>
        {KINDS.map(({ kind, label }) => (
          <div key={kind}>
            <div className="hb-group">{label}</div>
            {HALTING_CASES.filter((c) => c.kind === kind).map((c) => (
              <button key={c.id} className={`hb-item ${openId === c.id ? 'on' : ''}`} onClick={() => open(c)}>
                <span className="hb-mark"><Mark c={c} status={status} /></span>
                <span className="hb-name">{c.title}</span>
                <span className="hb-pay">{c.kind === 'golf' ? c.tiers.reduce((s, t) => s + t.pay, 0) : c.bounty}</span>
              </button>
            ))}
          </div>
        ))}
        {error && <div className="hb-fault">{error}</div>}
      </nav>

      <section className="hb-case">
        {current ? <CaseFile key={current.id} c={current} status={status} source={source} onStatus={setStatus} /> : <Manual />}
      </section>

      <section className="hb-bench" aria-label="Sandbox">
        <Sandbox
          source={source} onSource={editSource} inputs={inputs} onInputs={editInputs} active={active}
          readOnlyNote={current && current.kind !== 'golf' ? 'Edit freely: the case file keeps the original.' : undefined}
        />
        {current && <button className="hb-link" onClick={() => editSource(originalSource(current))}>Restore the case’s original text</button>}
      </section>
    </div>
  );
}

function Mark({ c, status }: { c: HaltingCase; status: HaltingStatus | null }) {
  if (c.kind === 'golf') {
    const got = status?.golf[c.id] ?? -1;
    return <>{c.tiers.map((_, i) => (i <= got ? '●' : '○')).join('')}</>;
  }
  return <>{status?.solved.includes(c.id) ? '■' : '□'}</>;
}

function CaseFile({ c, status, source, onStatus }: { c: HaltingCase; status: HaltingStatus | null; source: string; onStatus: (s: HaltingStatus) => void }) {
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<FilingResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const until = status?.cooldowns[c.id] ?? 0;
  useEffect(() => {
    if (until <= now) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [until, now]);
  const cooling = until > now ? Math.ceil((until - now) / 1000) : 0;

  const file = async (body: { answer?: string; source?: string }) => {
    setBusy(true); setError('');
    try {
      const r = await call<FilingResult>('/api/halting/file', { id: c.id, ...body });
      setResult(r); onStatus(r.status); setNow(Date.now());
      if (r.paid) refreshWallet();
    } catch (e) {
      setResult(null); setError((e as Error).message);
    } finally { setBusy(false); }
  };

  const solved = c.kind !== 'golf' && status?.solved.includes(c.id);
  const kindName = c.kind.toUpperCase();

  return (
    <div className="hb-file">
      <div className="hb-file-head">
        <span>CASE {caseNo(c)} · {kindName}</span>
        {c.kind !== 'golf' && <span>BOUNTY {formatCC(c.bounty * CC_UNITS)}</span>}
        {solved && <span className="hb-stamp">PAID</span>}
      </div>
      <h2>{c.title}</h2>
      <p className="hb-brief">{c.brief}</p>
      {c.note && <p className="hb-note">{c.note}</p>}

      {c.kind === 'golf' ? (
        <Golf c={c} status={status} source={source} busy={busy} onFile={() => file({ source })} />
      ) : c.choices ? (
        <div className="hb-choices">
          {c.choices.map((ch) => (
            <button key={ch.value} className="hb-btn" disabled={busy || !!cooling} onClick={() => file({ answer: ch.value })}>{ch.label}</button>
          ))}
        </div>
      ) : (
        <form className="hb-answer" onSubmit={(e) => { e.preventDefault(); if (answer.trim()) file({ answer }); }}>
          <span className="hb-prompt">&gt;</span>
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="whole number" aria-label="Answer" inputMode="numeric" />
          <button className="hb-btn hb-primary" disabled={busy || !!cooling || !answer.trim()}>{cooling ? `CLOSED ${cooling}s` : 'FILE'}</button>
        </form>
      )}

      {error && <div className="hb-fault">{error}</div>}
      {result && (
        <div className={`hb-verdict ${result.verdict}`}>
          <span className="hb-stamp">{result.verdict.toUpperCase()}</span>
          <span>{result.message}{result.paid ? ` ${formatCC(result.paid, { signed: true })}.` : ''}</span>
          {result.failures?.map((f, i) => (
            <div key={i} className="hb-fail">
              {c.kind === 'golf' && c.inputs.map((r, k) => `${r}=${f.inputs[k]}`).join(' ')} → expected [{f.expected.join(', ')}], got {f.got === 'timeout' ? 'no halt' : `[${f.got.join(', ')}]`}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Golf: the tiers, a local check against the shown tests, and filing. */
function Golf({ c, status, source, busy, onFile }: { c: GolfCase; status: HaltingStatus | null; source: string; busy: boolean; onFile: () => void }) {
  const parsed = parseTally(source);
  const length = parsed.program?.code.length;
  const got = status?.golf[c.id] ?? -1;
  const checks = parsed.program
    ? c.tests.map((inp) => {
      const s = tallyRun(parsed.program!, inp, GOLF_MAX_STEPS);
      const want = c.expect(inp);
      return { inp, ok: s.status === 'halted' && s.out.join(',') === want.join(','), want };
    })
    : [];

  return (
    <>
      <div className="hb-tiers">
        {c.tiers.map((t, i) => (
          <div key={i} className={`hb-tier ${i <= got ? 'paid' : length !== undefined && length <= t.maxLength ? 'reach' : ''}`}>
            <span>≤ {t.maxLength} instr.</span><strong>{formatCC(t.pay * CC_UNITS)}</strong>{i <= got && <em>PAID</em>}
          </div>
        ))}
      </div>
      <div className="hb-checks">
        <span className="hb-label">INPUTS {c.inputs.join(' ')}</span>
        {checks.map(({ inp, ok, want }) => (
          <span key={inp.join(',')} className={ok ? 'ok' : 'bad'} title={`expects ${want.join(', ') || 'nothing'}`}>
            {ok ? '✓' : '✗'} {inp.map((v, k) => `${TALLY_REGS[k]}=${v}`).join(' ')}
          </span>
        ))}
        {!parsed.program && <span className="bad">program has faults</span>}
      </div>
      <div className="hb-answer">
        <span className="hb-dim">Files the sandbox program{length !== undefined ? ` (${length} instructions)` : ''}.</span>
        <button className="hb-btn hb-primary" disabled={busy || !parsed.program} onClick={onFile}>FILE</button>
      </div>
    </>
  );
}
