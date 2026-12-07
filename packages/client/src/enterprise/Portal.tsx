import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLIENT_COMMANDS, COMMANDS, COMMODITY_IDS, PART_IDS, expandVars, type CommandResult, type GameState } from '@enterprise/shared';
import { api, Unauthorized } from './api';
import { Terminal, type ConsoleLine } from './Terminal';
import { Finance, Fleet, Founding, Market, Messages, Overview, Sites, Survey } from './panels';
import { Box, cr, gameClock } from './ui';
import { flushOsState, setGameClock } from '../os/store';

export const VERSION = 'v1.0.1';
const PANELS = ['overview', 'fleet', 'sites', 'survey', 'market', 'finance', 'messages'] as const;
type Panel = (typeof PANELS)[number];
const APPS: Record<string, Panel> = { starmap: 'survey', 'fleet-monitor': 'fleet', 'market-ticker': 'market', ledger: 'finance' };
const SUBCOMMANDS: Record<string, string[]> = {
  survey: ['send', 'list'], outpost: ['build', 'list'], fleet: ['list', 'buy', 'hauler', 'probe'], market: ['sell', 'all'],
  queue: ['haul', 'remove', 'clear'], finance: ['loan', 'repay'], messages: ['read'], company: ['found', 'dissolve'], dissolve: ['confirm'], exit: ['confirm'],
  run: Object.keys(APPS), open: [...PANELS],
  repair: [...PART_IDS, 'all'], restore: [...PART_IDS, 'all'], replace: [...PART_IDS],
};
const pinKey = (line: string) => `pin:${line}`;
const isPin = (page: string) => page.startsWith('pin:');

function loadPins(): string[] {
  try {
    return JSON.parse(localStorage.getItem('enterprise.pins') ?? '[]');
  } catch {
    return [];
  }
}

export interface PortalProps {
  /** Visible (not minimized, covered or in a hidden tab): poll and tick only then. */
  active: boolean;
  /** Frontmost window: keyboard shortcuts apply only then. */
  focused: boolean;
  onLogout: () => void;
  /** Close the Enterprise Terminal window (state is saved first). */
  onExit: () => void;
  /** Lets COS-9 focus the prompt (Esc, Ctrl+K). */
  registerFocus: (fn: (() => void) | null) => void;
}

export function Portal({ active, focused, onLogout, onExit, registerFocus }: PortalProps) {
  const [state, setState] = useState<GameState | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [page, setPage] = useState<string>('overview');
  const [visited, setVisited] = useState<string[]>(['overview']);
  const [pins, setPins] = useState<string[]>(loadPins);
  const [pinOut, setPinOut] = useState<Record<string, CommandResult>>({});
  const [lines, setLines] = useState<ConsoleLine[]>([
    { kind: 'sys', text: `ENTERPRISE PORTAL ${VERSION}. Type "help" for commands. Alt+1..7 switches panels. Esc or Ctrl+K focuses this prompt. "exit" closes the app.` },
  ]);
  const [crt, setCrt] = useState(() => localStorage.getItem('enterprise.crt') !== 'off');
  const [scaleDraft, setScaleDraft] = useState<string | null>(null);
  const seenMsg = useRef<number | null>(null);
  // An open y/n question from the server. The ref is what run() reads; the state redraws the prompt.
  const askRef = useRef<CommandResult['prompt'] | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = useCallback((q: CommandResult['prompt'] | null) => { askRef.current = q; setAsking(!!q); }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef(page);
  pageRef.current = page;

  useEffect(() => {
    registerFocus(() => inputRef.current?.focus());
    return () => registerFocus(null);
  }, [registerFocus]);
  useEffect(() => localStorage.setItem('enterprise.pins', JSON.stringify(pins)), [pins]);

  const go = useCallback((next: string) => {
    setPage(next);
    setVisited((v) => [...v.filter((p) => p !== next), next].slice(-50));
  }, []);

  const print = useCallback((kind: ConsoleLine['kind'], ...text: string[]) => {
    setLines((l) => [...l, ...text.map((t) => ({ kind, text: t }))].slice(-500));
  }, []);

  /** Re-run the active pinned page so it stays live. */
  const refreshPin = useCallback(async (line: string) => {
    try {
      const r = await api.peek(line);
      setPinOut((o) => ({ ...o, [line]: r }));
    } catch (e) {
      if (e instanceof Unauthorized) onLogout();
    }
  }, [onLogout]);

  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      // Background refreshes render as a transition: React yields between slices,
      // so a window drag or typing never waits on a full portal re-render.
      startTransition(() => {
        setOffset(s.serverNow - Date.now());
        setState(s);
      });
      setGameClock(s);
      const msgs = s.company?.messages ?? [];
      const maxId = msgs[0]?.id ?? 0;
      if (seenMsg.current !== null) {
        const fresh = msgs.filter((m) => m.id > seenMsg.current!).reverse();
        if (fresh.length) print('sys', ...fresh.map((m) => `[inbox] ${m.subject}`));
      }
      seenMsg.current = Math.max(seenMsg.current ?? 0, maxId);
      if (isPin(pageRef.current)) await refreshPin(pageRef.current.slice(4));
    } catch (e) {
      if (e instanceof Unauthorized) onLogout();
    }
  }, [onLogout, print, refreshPin]);

  // Poll and tick only while visible; minimized or covered, the app does no work.
  useEffect(() => {
    if (!active) return;
    refresh();
    setNow(Date.now());
    const poll = setInterval(refresh, 2000);
    const clock = setInterval(() => startTransition(() => setNow(Date.now())), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, [refresh, active]);

  useEffect(() => {
    if (isPin(page)) refreshPin(page.slice(4));
  }, [page, refreshPin]);

  const varMap = useMemo(() => Object.fromEntries((state?.vars ?? []).map((v) => [v.name, v.value])), [state]);

  const unpin = useCallback((target: string) => {
    const removing = target === '*' ? pins : pins.filter((p) => p === target);
    if (!removing.length) return false;
    const left = pins.filter((p) => !removing.includes(p));
    setPins(left);
    const gone = new Set(removing.map(pinKey));
    setVisited((v) => {
      const kept = v.filter((p) => !gone.has(p));
      if (gone.has(pageRef.current)) setPage(kept[kept.length - 1] ?? 'overview');
      return kept.length ? kept : ['overview'];
    });
    return true;
  }, [pins]);

  const run = useCallback(async (typed: string) => {
    print('in', typed);
    const pending = askRef.current;
    if (pending) {
      ask(null);
      const a = typed.trim().toLowerCase();
      if (a === 'n' || a === 'no') return print('out', 'Cancelled.');
      if (a === 'y' || a === 'yes') {
        print('sys', `-> ${pending.yes}`);
        typed = pending.yes;
      }
      // Anything else drops the question and runs as a normal command.
    }
    const line = expandVars(typed.trim(), varMap);
    const [name, ...rest] = line.split(/\s+/);
    const arg = rest.join(' ');
    if (name === 'clear') return setLines([]);
    if (name === 'exit') {
      if (arg === 'confirm') {
        print('out', 'Saving state and closing Enterprise Terminal...');
        await flushOsState().catch(() => {});
        return onExit();
      }
      if (arg) return print('err', 'usage: exit | exit confirm');
      return print('out',
        'exit closes the Enterprise Terminal window. You stay logged in and your company keeps running.',
        `  - The console will be cleared.`,
        `  - Pinned pages will be removed${pins.length ? ` (${pins.join(', ')})` : ''}.`,
        `  - Saved names are kept${Object.keys(varMap).length ? ` (${Object.keys(varMap).length})` : ''}.`,
        'Type "exit confirm" to close. Reopen it from the desktop or the bar.');
    }
    if (name === 'open' || name === 'run') {
      const target = name === 'run'
        ? APPS[arg]
        : (PANELS as readonly string[]).includes(arg) ? arg : pins.includes(arg) ? pinKey(arg) : undefined;
      if (!target) return print('err', `usage: ${name === 'run' ? `run <${Object.keys(APPS).join('|')}>` : `open <${[...PANELS, ...pins].join('|')}>`}`);
      go(target);
      return print('out', name === 'run' ? `Launching ${arg}...` : `Opened ${arg}.`);
    }
    if (name === 'pin') {
      if (!arg) return print('err', 'usage: pin <read-only command>, e.g. pin help');
      // Keep the page name as typed, so "pin myvar" stays readable.
      const label = typed.trim().replace(/^pin\s+/, '');
      if (pins.includes(label)) {
        go(pinKey(label));
        return print('out', `"${label}" is already pinned. Opened it.`);
      }
      try {
        const r = await api.peek(label);
        if (!r.ok) return print('err', ...r.output);
        setPinOut((o) => ({ ...o, [label]: r }));
        setPins((p) => [...p, label]);
        go(pinKey(label));
        return print('out', `Pinned "${label}". Remove with "unpin ${label}".`);
      } catch (e) {
        if (e instanceof Unauthorized) return onLogout();
        return print('err', `!! ${(e as Error).message}`);
      }
    }
    if (name === 'unpin') {
      const label = typed.trim().replace(/^unpin\s*/, '');
      if (!label) return print('err', 'usage: unpin <page> | unpin *');
      if (!unpin(label)) return print('err', `No pinned page "${label}". Pinned: ${pins.join(', ') || 'none'}.`);
      return print('out', label === '*' ? 'Unpinned all pages.' : `Unpinned "${label}".`);
    }
    try {
      const r = await api.command(typed);
      print(r.ok ? 'out' : 'err', ...r.output);
      if (r.prompt) {
        print('out', r.prompt.question);
        ask(r.prompt);
      }
    } catch (e) {
      if (e instanceof Unauthorized) return onLogout();
      print('err', `!! ${(e as Error).message}`);
    }
    await refresh();
  }, [print, refresh, onLogout, onExit, go, pins, unpin, varMap, ask]);

  // Alt+1..7 switches panels while this window is in front. Esc/Ctrl+K are handled by COS-9.
  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && /^Digit[1-7]$/.test(e.code)) {
        e.preventDefault();
        go(PANELS[Number(e.code.slice(5)) - 1]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, focused]);

  const handles = useMemo(() => {
    const c = state?.company;
    const names = (state?.vars ?? []).map((v) => v.name);
    if (!c) return names;
    return [
      ...c.ships.map((s) => s.handle), ...c.outposts.map((o) => o.handle), ...c.stations.map((s) => s.handle),
      ...c.worlds.map((w) => w.name), ...c.worlds.flatMap((w) => w.deposits.map((d) => d.handle)), ...COMMODITY_IDS, ...names,
    ];
  }, [state]);

  const complete = useCallback((line: string) => {
    const parts = line.split(' ');
    // A leading repeat count ("3 queue haul ...") completes like the command after it.
    const words = /^\d+$/.test(parts[0]!) && parts.length > 1 ? parts.slice(1) : parts;
    const token = parts[parts.length - 1] ?? '';
    const comma = token.lastIndexOf(',');
    const head = comma >= 0 ? token.slice(0, comma + 1) : '';
    const last = token.slice(comma + 1);
    const cmd = words[0]!;
    const commandNames = [...COMMANDS, ...CLIENT_COMMANDS].map((c) => c.name);
    const pool = words.length === 1
      ? [...commandNames, ...(state?.vars ?? []).map((v) => v.name)]
      : cmd === 'help' ? commandNames
      : cmd === 'unpin' ? ['*', ...pins]
      : cmd === 'open' ? [...PANELS, ...pins]
      : cmd === 'pin' && words.length === 2 ? commandNames
      : [...(SUBCOMMANDS[cmd] ?? []), ...(SUBCOMMANDS[words[1] ?? ''] ?? []), ...handles];
    const options = [...new Set(pool.filter((p) => p.toLowerCase().startsWith(last.toLowerCase())))];
    if (!options.length) return { line, options: [] };
    let prefix = options[0]!;
    for (const o of options) while (!o.toLowerCase().startsWith(prefix.toLowerCase())) prefix = prefix.slice(0, -1);
    const done = options.length === 1;
    parts[parts.length - 1] = head + (done ? options[0]! : prefix.length >= last.length ? prefix : last);
    // After an outpost, leave room to type a comma for another stop.
    const space = done && !options[0]!.startsWith('outpost-');
    return { line: parts.join(' ') + (space ? ' ' : ''), options };
  }, [handles, pins, state]);


  function applyScale() {
    if (scaleDraft === null) return;
    const v = scaleDraft.trim();
    setScaleDraft(null);
    if (v && Number(v) !== state?.timeScale) run(`timescale ${v}`);
  }

  const serverNow = now + offset;
  const c = state?.company ?? null;
  const unread = c?.messages.filter((m) => !m.read).length ?? 0;
  const props = c ? { c, now: serverNow, scale: state!.timeScale, run } : null;
  const activePin = isPin(page) ? page.slice(4) : null;

  return (
    <div className={`portal ${crt ? 'crt' : ''}`}>
      <header className="header">
        <span className="em">{c ? c.name.toUpperCase() : 'ENTERPRISE'}</span>
        {c && <>
          <span>CREDITS <b className={c.credits < 0 ? 'warn' : 'em'}>{cr(c.credits)}</b></span>
          <span>DEBT <b>{cr(c.debt)}</b></span>
          <span>RATING <b className="em">{c.rating}</b></span>
          <span>{gameClock(serverNow, c.foundedAt, state!.timeScale)}</span>
          {c.insolventSince && <span className="danger-text blink">!! OVERDRAWN</span>}
        </>}
        <span className="spacer" />
        {state && (
          <span className="tools">
            <label className="timescale" title={state.devTools ? 'Game minutes per real minute. Enter to apply (dev only).' : 'Game minutes per real minute'}>
              TIME x
              {state.devTools ? (
                <input
                  className="num scale-input"
                  value={scaleDraft ?? String(state.timeScale)}
                  onFocus={() => setScaleDraft(String(state.timeScale))}
                  onChange={(e) => setScaleDraft(e.target.value)}
                  onBlur={applyScale}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setScaleDraft(null);
                  }}
                  inputMode="decimal"
                  aria-label="Time multiplier"
                />
              ) : <b className="em">{state.timeScale}</b>}
            </label>
            <button className="btn link" onClick={() => { setCrt(!crt); localStorage.setItem('enterprise.crt', crt ? 'off' : 'on'); }}>crt:{crt ? 'on' : 'off'}</button>
            <button className="btn link" onClick={() => run('exit confirm')} title="Save and close Enterprise Terminal (console and pinned pages clear; you stay logged in)">exit</button>
            <button className="btn link" onClick={onLogout}>logout</button>
          </span>
        )}
      </header>
      <nav className="menu">
        {PANELS.map((p, i) => (
          <button key={p} className={`menu-item ${page === p ? 'active' : ''}`} onClick={() => go(p)} disabled={!c}>
            <span className="dim">{i + 1}</span> {p.toUpperCase()}{p === 'messages' && unread ? ` (${unread})` : ''}
          </button>
        ))}
        {pins.length > 0 && <div className="menu-sep">── PINNED ──</div>}
        {pins.map((p) => (
          <div key={p} className={`menu-item pinned ${page === pinKey(p) ? 'active' : ''}`}>
            <button className="pin-open" onClick={() => go(pinKey(p))} title={p}>{p}</button>
            <button className="pin-x" onClick={() => { print('in', `unpin ${p}`); unpin(p); print('out', `Unpinned "${p}".`); }} aria-label={`Unpin ${p}`}>×</button>
          </div>
        ))}
      </nav>
      <main className="main">
        {!state ? <p>LOADING<span className="cursor" /></p>
          : activePin !== null ? (
            <Box title={activePin.toUpperCase()} actions={<span className="dim">live · unpin {activePin}</span>}>
              <pre className={`page-out ${pinOut[activePin]?.ok === false ? 'err' : ''}`}>{pinOut[activePin]?.output.join('\n') ?? 'Loading…'}</pre>
            </Box>
          )
          : !props ? <Founding state={state} run={run} />
          : (
            <>
              {page === 'overview' && <Overview {...props} />}
              {page === 'fleet' && <Fleet {...props} />}
              {page === 'sites' && <Sites {...props} />}
              {page === 'survey' && <Survey {...props} />}
              {page === 'market' && <Market {...props} />}
              {page === 'finance' && <Finance {...props} />}
              {page === 'messages' && <Messages {...props} />}
            </>
          )}
      </main>
      <aside className="feed">
        <div className="feed-title">── FEED ──</div>
        {c?.messages.slice(0, 25).map((m) => (
          <div key={m.id} className={`feed-item k-${m.kind} ${m.read ? 'read' : ''}`} onClick={() => go('messages')}>
            <span className="dim">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> {m.subject}
          </div>
        ))}
      </aside>
      <Terminal lines={lines} onSubmit={run} complete={complete} inputRef={inputRef} asking={asking} />
    </div>
  );
}
