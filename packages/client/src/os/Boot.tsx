import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { clampDay, dayName, todayDay, type BootConfig, type BootPanel } from '@enterprise/shared';
import { enterFullscreen } from './fullscreen';
import { MemoryMapPanel, StellarClockPanel, type RefState } from './BootPanels';
import { CompositorPanel, KernelPanel, RelayPanel, SessionPanel, SignaturePanel, TelemetryStrip } from './BootInstruments';

/*
 * Everything you'd want to tweak (CRT effects, speed, panels, how it's left,
 * whether it can be skipped) is a BOOT_* setting in .env: see BootConfig in
 * packages/shared/src/config.ts. This file is the sequence itself.
 */

/** How long the CRT power-on and power-off take (match os.css). They don't follow BOOT_SPEED. */
const CRT_ON_MS = 1100;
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
 * Panels on the shelf: built (BootInstruments.tsx) but not shown, with no place
 * in the bay's grid (os.css). Their checks run as plain quick lines, like a
 * panel switched off with BOOT_PANEL_<NAME>=off.
 */
const SHELVED = new Set<PanelKind>(['peripherals']);
const QUICK_CHECK_MS = 900;
const CHECKS = ALL_CHECKS.map((c) => check(c.label));
const CHIPS = 6;
const PROMPTS: Record<BootConfig['exit'], string> = { enter: '[Press ENTER to continue]', any: '[Press any key to continue]', auto: 'Starting session...' };

/**
 * Timeline in ms. At BOOT_SPEED=1 the whole boot takes ~25 s and waits at the
 * end; the speed divides every step except the CRT effects.
 */
function timeline(cfg: BootConfig) {
  const k = 1 / cfg.speed;
  const shown = (p?: PanelKind) => !!p && !SHELVED.has(p) && cfg.panels[p as BootPanel] !== false;
  const list = ALL_CHECKS.map((c) => ({ panel: shown(c.panel) ? c.panel : undefined, ms: (shown(c.panel) || !c.panel ? c.ms : QUICK_CHECK_MS) * k }));
  const crt = cfg.crtOn ? CRT_ON_MS : 0;
  const header = 160 * k;
  /** Today's Calendar name appears once the header is out. */
  const date = crt + (HEADER.length + 1) * header;
  const checkStart = date + 400 * k;
  /** When each check starts, and when it says OK (near its end). */
  const checkAt = list.map((_, i) => checkStart + list.slice(0, i).reduce((n, c) => n + c.ms, 0));
  const checkOk = list.map((c, i) => checkAt[i]! + c.ms * 0.85);
  const checksEnd = checkAt[list.length - 1]! + list[list.length - 1]!.ms;
  return {
    list, crt, header, date, checkStart, checkAt, checkOk, checksEnd,
    prompt: checksEnd + 400 * k,
    /** Quiet pause after the prompt prints before the chips start pulsing. */
    pulseDelay: 1500,
  };
}

/**
 * COS-9 boot screen. Lines appear on timers. The colour chips light in
 * sequence across the checks, settle, then after a pause pulse slowly one
 * after another until the user continues. Some checks wake an instrument
 * panel on the right, which keeps running after the boot is done. By default
 * it can't be skipped and, once the prompt prints, Enter continues (BOOT_SKIPPABLE,
 * BOOT_EXIT). `ready` is false until the session check finishes; continuing waits for it.
 * Today's name appears once the stellar reference locks, and dims while it slips.
 * Continuing also asks for full screen again (unless BOOT_FULLSCREEN=off), in case
 * the sign-in or Reboot click didn't get it.
 */
export function Boot({ config, ready, operator, onDone }: {
  /** The BOOT_* settings, read once when the boot starts. */
  config: BootConfig;
  ready: boolean;
  /** Signed-in email once the session check knows it; null with no session. */
  operator?: string | null;
  onDone: () => void;
}) {
  const [cfg] = useState(config);
  const T = useMemo(() => timeline(cfg), [cfg]);
  const [t, setT] = useState(0);
  // Today's formal name from the Calendar, e.g. "Orryxir Prime ⟁ 2nd Vigil of Trakethan Hollow", read once per boot.
  const date = useMemo(() => dayName(clampDay(todayDay())), []);
  const [wantsOut, setWantsOut] = useState(false);
  const finished = t >= T.prompt;
  const [pulsing, setPulsing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [refState, setRefState] = useState<RefState>('acq');
  const today = useMemo(() => clampDay(todayDay()), []);

  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(() => setPulsing(true), T.pulseDelay);
    return () => clearTimeout(id);
  }, [finished, T]);

  useEffect(() => {
    if (finished) return;
    const steps = [
      ...HEADER.map((_, i) => T.crt + (i + 1) * T.header),
      T.date,
      ...T.checkAt, ...T.checkOk,
      T.prompt,
    ];
    const timers = steps.map((at) => setTimeout(() => setT((cur) => Math.max(cur, at)), at));
    return () => timers.forEach(clearTimeout);
  }, [finished, T]);

  // Browsers only allow full screen from a key or click, so ask inside the handler.
  const leave = () => {
    if (cfg.fullscreen) enterFullscreen().catch(() => {});
    setWantsOut(true);
  };

  // Once the boot is done: Enter continues (BOOT_EXIT=enter), any key or click (any), or it goes on its own (auto).
  useEffect(() => {
    if (!finished) return;
    if (cfg.exit === 'auto') {
      const id = setTimeout(() => setWantsOut(true), cfg.autoExitMs);
      return () => clearTimeout(id);
    }
    const onKey = (e: KeyboardEvent) => {
      if (cfg.exit === 'enter' && e.key !== 'Enter') return;
      e.preventDefault();
      leave();
    };
    const onClick = () => leave();
    addEventListener('keydown', onKey);
    if (cfg.exit === 'any') addEventListener('pointerdown', onClick);
    return () => { removeEventListener('keydown', onKey); removeEventListener('pointerdown', onClick); };
  }, [finished, cfg]);

  // BOOT_SKIPPABLE=on: Esc jumps to the end and leaves (after the session check).
  useEffect(() => {
    if (!cfg.skippable || finished) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setT(T.prompt);
      leave();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [cfg, finished, T]);

  useEffect(() => {
    if (!wantsOut || !ready) return;
    if (!cfg.crtOff || matchMedia('(prefers-reduced-motion: reduce)').matches) { onDone(); return; }
    setClosing(true);
    const id = setTimeout(onDone, CRT_OFF_MS);
    return () => clearTimeout(id);
  }, [wantsOut, ready, onDone]);

  const headerShown = (i: number) => t >= T.crt + (i + 1) * T.header;
  const checkShown = (i: number) => t >= T.checkAt[i]!;
  const checkOk = (i: number) => t >= T.checkOk[i]!;
  // Chips light across the checks.
  const lit = finished ? CHIPS : Math.max(0, Math.min(CHIPS, Math.floor(((t - T.checkStart) / (T.checksEnd - T.checkStart)) * CHIPS) + (t >= T.checkStart ? 1 : 0)));
  // The date waits for the stellar reference to lock; with that panel off it shows after the header.
  const dateState: RefState = T.list.some((c) => c.panel === 'clock') ? refState : t >= T.date ? 'lock' : 'acq';
  /** A panel shows once its check starts, unless it's shelved or switched off. */
  const panelShown = (kind: PanelKind) => { const i = T.list.findIndex((c) => c.panel === kind); return i >= 0 && checkShown(i); };
  const panelMs = (kind: PanelKind) => T.list.find((c) => c.panel === kind)?.ms ?? 0;

  return (
    <div className="cos-boot" role="status" aria-live="polite">
      <div className={`cos-boot-screen${cfg.crtOn ? ' crt-on' : ''}${closing ? ' crt-off' : ''}`}>
      <div className="cos-boot-inner">
        {HEADER.map((l, i) => (
          <div key={i} className={`cos-boot-line ${l.cls} ${headerShown(i) ? '' : 'hidden'}`}>{l.text}</div>
        ))}
        <div className={`cos-chips ${finished ? 'settled' : ''} ${pulsing ? 'pulsing' : ''}`} aria-hidden="true">
          {Array.from({ length: CHIPS }, (_, i) => (
            <span key={i} className={`cos-chip ${i < lit ? 'on' : ''}`} style={{ color: `var(--chip-${i + 1})`, '--i': i } as CSSProperties} />
          ))}
        </div>
        <div className={`cos-boot-date ${dateState === 'acq' ? 'hidden' : dateState === 'lock' ? '' : dateState}`} style={{ width: `${RULE.length}ch` }}><span>{date}</span></div>
        {CHECKS.map((c, i) => (
          <div key={c} className={`cos-boot-line ${checkShown(i) ? '' : 'hidden'}`}>
            {c} <span className="ok">{checkOk(i) ? 'OK' : ''}</span>
          </div>
        ))}
        <div className={`cos-boot-prompt ${finished ? '' : 'hidden'}`} style={{ visibility: finished ? 'visible' : 'hidden' }}>
          {wantsOut && !ready ? 'Contacting node...' : PROMPTS[cfg.exit]}<span className="cursor" />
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
      <div className="cos-boot-strip" aria-hidden="true">{cfg.telemetry && t >= T.checkStart && <TelemetryStrip />}</div>
      </div>
    </div>
  );
}
