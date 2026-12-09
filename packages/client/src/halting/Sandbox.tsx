import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { SANDBOX_MAX_STEPS, TALLY_MAX_INPUT, TALLY_REGS, parseTally, tallyRun, tallyStart, tallyStep, type TallyState } from '@enterprise/shared';

/*
 * The TALLY-6 sandbox: an editor with a line gutter, the machine's registers,
 * tape and step count, and Step / Play / Run / Reset. Runs entirely in the
 * browser through shared/tally.ts, the same code the server judges with.
 */

const SPEEDS = [
  { label: '1×', perTick: 1, ms: 180 },
  { label: '20×', perTick: 4, ms: 40 },
  { label: 'MAX', perTick: 5_000, ms: 30 },
] as const;

interface Props {
  source: string;
  onSource: (s: string) => void;
  inputs: number[];
  onInputs: (v: number[]) => void;
  /** Window is visible: Play only runs while it is. */
  active: boolean;
  readOnlyNote?: string;
}

export function Sandbox({ source, onSource, inputs, onInputs, active, readOnlyNote }: Props) {
  const parsed = useMemo(() => parseTally(source), [source]);
  const machine = useRef<TallyState>(tallyStart(inputs));
  const [, redraw] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const gutter = useRef<HTMLDivElement>(null);

  const reset = () => { machine.current = tallyStart(inputs); setPlaying(false); redraw((n) => n + 1); };
  // A new program or new inputs start a fresh machine.
  useEffect(reset, [source, inputs.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = parsed.program;
  const m = machine.current;
  const done = !p || m.status !== 'running';

  useEffect(() => {
    if (!playing || !active || !p) return;
    const { perTick, ms } = SPEEDS[speed]!;
    const t = setInterval(() => {
      tallyRun(p, inputs, perTick, machine.current);
      if (machine.current.status !== 'running' || machine.current.steps >= SANDBOX_MAX_STEPS) setPlaying(false);
      redraw((n) => n + 1);
    }, ms);
    return () => clearInterval(t);
  }, [playing, active, p, speed, inputs]);

  const step = () => { if (p) { tallyStep(p, m); redraw((n) => n + 1); } };
  const run = () => { if (p) { setPlaying(false); tallyRun(p, inputs, SANDBOX_MAX_STEPS, m); redraw((n) => n + 1); } };

  const lines = source.split('\n');
  const errLines = new Map(parsed.errors.map((e) => [e.line, e.message]));
  const pcLine = p && m.status === 'running' ? p.code[m.pc]?.line : undefined;

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.currentTarget, a = el.selectionStart, b = el.selectionEnd;
    onSource(source.slice(0, a) + '  ' + source.slice(b));
    requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
  };

  const statusText = !p ? 'FAULT' : m.status === 'halted' ? 'HALTED' : m.status === 'tape-full' ? 'TAPE FULL' : m.steps === 0 ? 'READY' : m.steps >= SANDBOX_MAX_STEPS ? 'STILL RUNNING' : playing ? 'RUNNING' : 'PAUSED';

  return (
    <div className="hb-sandbox">
      <div className="hb-editor">
        <div className="hb-gutter" ref={gutter} aria-hidden>
          {lines.map((_, i) => (
            <div key={i} className={i + 1 === pcLine ? 'pc' : errLines.has(i + 1) ? 'err' : ''} title={errLines.get(i + 1)}>
              {i + 1 === pcLine ? '▶' : i + 1}
            </div>
          ))}
        </div>
        <textarea
          className="hb-code" spellCheck={false} value={source} aria-label="TALLY-6 program"
          onChange={(e) => onSource(e.target.value)} onKeyDown={onKey}
          onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
        />
      </div>

      <div className="hb-machine">
        <div className="hb-regs">
          {TALLY_REGS.map((r, i) => (
            <label key={r} className="hb-reg">
              <span>{r}</span>
              {m.steps === 0 ? (
                <input
                  inputMode="numeric" value={inputs[i] ?? 0} aria-label={`Register ${r} input`}
                  onChange={(e) => {
                    const v = Math.min(TALLY_MAX_INPUT, Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0)));
                    const next = TALLY_REGS.map((_, k) => inputs[k] ?? 0);
                    next[i] = v;
                    onInputs(next);
                  }}
                />
              ) : (
                <strong>{m.regs[i]!.toLocaleString('en-US')}</strong>
              )}
            </label>
          ))}
        </div>
        <div className="hb-readout">
          <span className={`hb-lamp ${statusText.toLowerCase().replace(' ', '-')}`}>{statusText}</span>
          <span>STEPS <strong>{m.steps.toLocaleString('en-US')}</strong></span>
          <span>LEN <strong>{p ? p.code.length : '—'}</strong></span>
        </div>
        <div className="hb-tape" aria-label="Output tape">
          <span className="hb-label">TAPE</span>
          {m.out.length ? (m.out.length > 60 ? '… ' : '') + m.out.slice(-60).map((v) => v.toLocaleString('en-US')).join('  ') : <span className="hb-dim">empty</span>}
        </div>
        {parsed.errors[0] && <div className="hb-fault">Line {parsed.errors[0].line}: {parsed.errors[0].message}</div>}
        {readOnlyNote && <div className="hb-dim hb-small">{readOnlyNote}</div>}
        <div className="hb-controls">
          <button className="hb-btn" onClick={step} disabled={done}>STEP</button>
          <button className="hb-btn" onClick={() => setPlaying((x) => !x)} disabled={done}>{playing ? 'PAUSE' : 'PLAY'}</button>
          <button className="hb-btn" onClick={run} disabled={done} title={`Runs up to ${SANDBOX_MAX_STEPS.toLocaleString('en-US')} steps`}>RUN</button>
          <button className="hb-btn" onClick={reset}>RESET</button>
          <span className="hb-seg" role="group" aria-label="Play speed">
            {SPEEDS.map((s, i) => <button key={s.label} className={i === speed ? 'on' : ''} onClick={() => setSpeed(i)}>{s.label}</button>)}
          </span>
        </div>
      </div>
    </div>
  );
}
