import { useEffect, useState, type CSSProperties } from 'react';

const RULE = '====================================================';
const HEADER = [
  { text: RULE, cls: 'dim' },
  { text: '   C O S M O S   A S T R O - L O G I C   C O R P .', cls: 'em' },
  { text: '   COS-9 // CORE OPERATING STANDARD', cls: '' },
  { text: '   All Rights Reserved.', cls: 'dim' },
  { text: RULE, cls: 'dim' },
];
const CHECKS = [
  '> Initializing COS-9 microkernel .........',
  '> Loading display & window compositor ....',
  '> Syncing local node preferences .........',
  '> Verifying session security state .......',
];
const CHIPS = 6;

/** Timeline in ms. The whole boot takes ~2.6 s and can be skipped at any point. */
const T_HEADER = 120;
const T_CHECK_START = 800;
const T_CHECK = 380;
const T_PROMPT = T_CHECK_START + CHECKS.length * T_CHECK + 260;
/** Quiet pause after the prompt prints before the chips start pulsing. */
const T_PULSE_DELAY = 1500;

/**
 * COS-9 boot screen. Lines appear on timers (no per-frame JS). The colour
 * chips light in sequence across the checks, settle, then after a pause pulse
 * slowly one after another until the user continues.
 * `ready` is false until the session check finishes; continuing waits for it.
 */
export function Boot({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [t, setT] = useState(0);
  const [wantsOut, setWantsOut] = useState(false);
  const finished = t >= T_PROMPT;
  const [pulsing, setPulsing] = useState(false);

  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(() => setPulsing(true), T_PULSE_DELAY);
    return () => clearTimeout(id);
  }, [finished]);

  useEffect(() => {
    if (finished) return;
    const steps = [
      ...HEADER.map((_, i) => (i + 1) * T_HEADER),
      ...CHECKS.flatMap((_, i) => [T_CHECK_START + i * T_CHECK, T_CHECK_START + i * T_CHECK + T_CHECK * 0.6]),
      T_PROMPT,
    ];
    const timers = steps.map((at) => setTimeout(() => setT((cur) => Math.max(cur, at)), at));
    return () => timers.forEach(clearTimeout);
  }, [finished]);

  // Any key or click: first skips to the end, then continues.
  useEffect(() => {
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.key === 'Tab')) return;
      e.preventDefault();
      setT(T_PROMPT);
      setWantsOut(true);
    };
    addEventListener('keydown', go);
    addEventListener('pointerdown', go);
    return () => { removeEventListener('keydown', go); removeEventListener('pointerdown', go); };
  }, []);

  useEffect(() => {
    if (wantsOut && ready) onDone();
  }, [wantsOut, ready, onDone]);

  const headerShown = (i: number) => t >= (i + 1) * T_HEADER;
  const checkShown = (i: number) => t >= T_CHECK_START + i * T_CHECK;
  const checkOk = (i: number) => t >= T_CHECK_START + i * T_CHECK + T_CHECK * 0.6;
  // Chips light across the four checks (6 chips over 4 checks).
  const lit = finished ? CHIPS : Math.max(0, Math.min(CHIPS, Math.floor(((t - T_CHECK_START) / (CHECKS.length * T_CHECK)) * CHIPS) + (t >= T_CHECK_START ? 1 : 0)));

  return (
    <div className="cos-boot" role="status" aria-live="polite">
      <div className="cos-boot-inner">
        {HEADER.map((l, i) => (
          <div key={i} className={`cos-boot-line ${l.cls} ${headerShown(i) ? '' : 'hidden'}`}>{l.text}</div>
        ))}
        <div className={`cos-chips ${finished ? 'settled' : ''} ${pulsing ? 'pulsing' : ''}`} aria-hidden="true">
          {Array.from({ length: CHIPS }, (_, i) => (
            <span key={i} className={`cos-chip ${i < lit ? 'on' : ''}`} style={{ color: `var(--chip-${i + 1})`, '--i': i } as CSSProperties} />
          ))}
        </div>
        {CHECKS.map((c, i) => (
          <div key={c} className={`cos-boot-line ${checkShown(i) ? '' : 'hidden'}`}>
            {c} <span className="ok">{checkOk(i) ? 'OK' : ''}</span>
          </div>
        ))}
        <div className={`cos-boot-prompt ${finished ? '' : 'hidden'}`} style={{ visibility: finished ? 'visible' : 'hidden' }}>
          {wantsOut && !ready ? 'Contacting node...' : '[Press any key or click to continue]'}<span className="cursor" />
        </div>
      </div>
    </div>
  );
}
