import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { clampDay, dayName, todayDay } from '@enterprise/shared';
import { enterFullscreen } from './fullscreen';
import { MemoryMapPanel, StellarClockPanel, type RefState } from './BootPanels';
import { CompositorPanel, KernelPanel, RelayPanel, SessionPanel, SignaturePanel, TelemetryStrip } from './BootInstruments';

/** CRT effects: the screen powers on into a line then opens up, and collapses back to a dot on continue. Flip either off here. */
const CRT_POWER_ON = true;
const CRT_POWER_OFF = true;
/** How long the power-off takes before the desktop appears (matches os.css). */
const CRT_OFF_MS = 650;

const RULE = '====================================================';
const HEADER = [
  { text: RULE, cls: 'dim' },
  { text: '   C O S M O S   A S T R O - L O G I C   C O R P .', cls: 'em' },
  { text: '   COS-9 // CORE OPERATING STANDARD', cls: '' },
  { text: '   All Rights Reserved.', cls: 'dim' },
  { text: '   COS-9 is a registered trademark of Cosmos', cls: 'dim' },
  { text: '   Astro-Logic Corp. Licensed, not sold. Use of', cls: 'dim' },
  { text: '   this terminal constitutes acceptance of the', cls: 'dim' },
  { text: '   COS-9 Operator Agreement (rev. 9.0.4) and all', cls: 'dim' },
  { text: '   addenda. Patents pending in 14 systems.', cls: 'dim' },
  { text: RULE, cls: 'dim' },
];
/** Dotted out to one width so the OKs line up. */
const check = (label: string) => `> ${label} `.padEnd(42, '.');
/** Each check and how long it takes (ms). Checks with a panel take longer so the panel can play out. */
type PanelKind = 'kernel' | 'memory' | 'signature' | 'clock' | 'compositor' | 'relay' | 'peripherals' | 'session';
const ALL_CHECKS: { label: string; ms: number; panel?: PanelKind }[] = [
  { label: 'Initializing COS-9 microkernel', ms: 2200, panel: 'kernel' },
  { label: 'Probing memory banks (6.02e23 YB)', ms: 3200, panel: 'memory' },
  { label: 'Validating firmware signature', ms: 2600, panel: 'signature' },
  { label: 'Calibrating stellar reference clock', ms: 7000, panel: 'clock' },
  { label: 'Loading display & window compositor', ms: 2400, panel: 'compositor' },
  { label: 'Mounting ledger volume /dev/cc0', ms: 800 },
  { label: 'Handshaking with relay buoy network', ms: 3200, panel: 'relay' },
  { label: 'Scanning for unlicensed peripherals', ms: 2800, panel: 'peripherals' },
  { label: 'Syncing local node preferences', ms: 700 },
  { label: 'Verifying session security state', ms: 2400, panel: 'session' },
];
/**
 * Panels on the shelf: built (BootInstruments.tsx) but not shown for now. Their
 * checks run as plain quick lines. Take one out of this set to bring it back
 * (it also needs a place in the bay's grid, os.css).
 */
const SHELVED = new Set<PanelKind>(['peripherals']);
const CHECK_LIST = ALL_CHECKS.map((c) => (c.panel && SHELVED.has(c.panel) ? { label: c.label, ms: 900 } : c));
const CHECKS = CHECK_LIST.map((c) => check(c.label));
const CHIPS = 6;

/** Timeline in ms. The whole boot takes ~25 s, can't be skipped, and waits for Enter at the end. */
const T_CRT = CRT_POWER_ON ? 1100 : 0;
const T_HEADER = 160;
/** Today's Calendar name appears once the header is out. */
const T_DATE = T_CRT + (HEADER.length + 1) * T_HEADER;
const T_CHECK_START = T_DATE + 400;
/** When each check starts, and when it says OK (near its end). */
const CHECK_AT = CHECK_LIST.map((_, i) => T_CHECK_START + CHECK_LIST.slice(0, i).reduce((n, c) => n + c.ms, 0));
const CHECK_OK = CHECK_LIST.map((c, i) => CHECK_AT[i]! + c.ms * 0.85);
const T_CHECKS_END = CHECK_AT[CHECK_LIST.length - 1]! + CHECK_LIST[CHECK_LIST.length - 1]!.ms;
const T_PROMPT = T_CHECKS_END + 400;
/** Quiet pause after the prompt prints before the chips start pulsing. */
const T_PULSE_DELAY = 1500;

/**
 * COS-9 boot screen. Lines appear on timers. The colour chips light in
 * sequence across the checks, settle, then after a pause pulse slowly one
 * after another until the user continues. Some checks wake an instrument
 * panel on the right, which keeps running after the boot is done. The boot
 * can't be skipped; once the prompt prints, Enter continues.
 * `ready` is false until the session check finishes; continuing waits for it.
 * Today's name appears once the stellar reference locks, and dims while it slips.
 * Continuing also asks for full screen again, in case the sign-in or Reboot click didn't get it.
 */
export function Boot({ ready, operator, onDone }: {
  ready: boolean;
  /** Signed-in email once the session check knows it; null with no session. */
  operator?: string | null;
  onDone: () => void;
}) {
  const [t, setT] = useState(0);
  // Today's formal name from the Calendar, e.g. "Orryxir Prime ⟁ 2nd Vigil of Trakethan Hollow", read once per boot.
  const date = useMemo(() => dayName(clampDay(todayDay())), []);
  const [wantsOut, setWantsOut] = useState(false);
  const finished = t >= T_PROMPT;
  const [pulsing, setPulsing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [refState, setRefState] = useState<RefState>('acq');
  const today = useMemo(() => clampDay(todayDay()), []);

  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(() => setPulsing(true), T_PULSE_DELAY);
    return () => clearTimeout(id);
  }, [finished]);

  useEffect(() => {
    if (finished) return;
    const steps = [
      ...HEADER.map((_, i) => T_CRT + (i + 1) * T_HEADER),
      T_DATE,
      ...CHECK_AT, ...CHECK_OK,
      T_PROMPT,
    ];
    const timers = steps.map((at) => setTimeout(() => setT((cur) => Math.max(cur, at)), at));
    return () => timers.forEach(clearTimeout);
  }, [finished]);

  // Only Enter continues, and only once the boot is done. Nothing skips it.
  useEffect(() => {
    if (!finished) return;
    const go = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // Browsers only allow full screen from a key or click, so ask now, inside the handler.
      enterFullscreen().catch(() => {});
      setWantsOut(true);
    };
    addEventListener('keydown', go);
    return () => removeEventListener('keydown', go);
  }, [finished]);

  useEffect(() => {
    if (!wantsOut || !ready) return;
    if (!CRT_POWER_OFF || matchMedia('(prefers-reduced-motion: reduce)').matches) { onDone(); return; }
    setClosing(true);
    const id = setTimeout(onDone, CRT_OFF_MS);
    return () => clearTimeout(id);
  }, [wantsOut, ready, onDone]);

  const headerShown = (i: number) => t >= T_CRT + (i + 1) * T_HEADER;
  const checkShown = (i: number) => t >= CHECK_AT[i]!;
  const checkOk = (i: number) => t >= CHECK_OK[i]!;
  // Chips light across the checks.
  const lit = finished ? CHIPS : Math.max(0, Math.min(CHIPS, Math.floor(((t - T_CHECK_START) / (T_CHECKS_END - T_CHECK_START)) * CHIPS) + (t >= T_CHECK_START ? 1 : 0)));
  const panelShown = (kind: PanelKind) => checkShown(CHECK_LIST.findIndex((c) => c.panel === kind));
  const panelMs = (kind: PanelKind) => CHECK_LIST.find((c) => c.panel === kind)!.ms;

  return (
    <div className="cos-boot" role="status" aria-live="polite">
      <div className={`cos-boot-screen${CRT_POWER_ON ? ' crt-on' : ''}${closing ? ' crt-off' : ''}`}>
      <div className="cos-boot-inner">
        {HEADER.map((l, i) => (
          <div key={i} className={`cos-boot-line ${l.cls} ${headerShown(i) ? '' : 'hidden'}`}>{l.text}</div>
        ))}
        <div className={`cos-chips ${finished ? 'settled' : ''} ${pulsing ? 'pulsing' : ''}`} aria-hidden="true">
          {Array.from({ length: CHIPS }, (_, i) => (
            <span key={i} className={`cos-chip ${i < lit ? 'on' : ''}`} style={{ color: `var(--chip-${i + 1})`, '--i': i } as CSSProperties} />
          ))}
        </div>
        <div className={`cos-boot-date ${refState === 'acq' ? 'hidden' : refState === 'lock' ? '' : refState}`} style={{ width: `${RULE.length}ch` }}><span>{date}</span></div>
        {CHECKS.map((c, i) => (
          <div key={c} className={`cos-boot-line ${checkShown(i) ? '' : 'hidden'}`}>
            {c} <span className="ok">{checkOk(i) ? 'OK' : ''}</span>
          </div>
        ))}
        <div className={`cos-boot-prompt ${finished ? '' : 'hidden'}`} style={{ visibility: finished ? 'visible' : 'hidden' }}>
          {wantsOut && !ready ? 'Contacting node...' : '[Press ENTER to continue]'}<span className="cursor" />
        </div>
      </div>
      {/* Instrument bay: panels wake with their checks and keep running. Room for more. */}
      <div className="cos-boot-bay" aria-hidden="true">
        {panelShown('kernel') && <KernelPanel dur={panelMs('kernel')} />}
        {panelShown('memory') && <MemoryMapPanel dur={panelMs('memory')} />}
        {panelShown('clock') && <StellarClockPanel dur={panelMs('clock')} day={today} onState={setRefState} />}
        {/* Shelved: PeripheralsPanel (see SHELVED). */}
      </div>
      {/* The low row: signature, session and compositor in three tall columns, relay under the bay, all the same height. */}
      <div className="cos-boot-low left" aria-hidden="true">
        {panelShown('signature') && <SignaturePanel dur={panelMs('signature')} />}
        {panelShown('session') && <SessionPanel dur={panelMs('session')} operator={operator} />}
        {panelShown('compositor') && <CompositorPanel dur={panelMs('compositor')} />}
      </div>
      <div className="cos-boot-low right" aria-hidden="true">{panelShown('relay') && <RelayPanel dur={panelMs('relay')} />}</div>
      {/* Telemetry runs along the bottom, full width, from the first check on. */}
      <div className="cos-boot-strip" aria-hidden="true">{t >= T_CHECK_START && <TelemetryStrip />}</div>
      </div>
    </div>
  );
}
