import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLIENT_COMMANDS, COMMANDS, COMMODITY_IDS, type GameState } from '@enterprise/shared';
import { api, Unauthorized } from './api';
import { Terminal, type ConsoleLine } from './Terminal';
import { Finance, Fleet, Founding, Market, Messages, Overview, Sites, Survey } from './panels';
import { cr, gameClock } from './ui';

const PANELS = ['overview', 'fleet', 'sites', 'survey', 'market', 'finance', 'messages'] as const;
type Panel = (typeof PANELS)[number];
const APPS: Record<string, Panel> = { starmap: 'survey', 'fleet-monitor': 'fleet', 'market-ticker': 'market', ledger: 'finance' };
const SUBCOMMANDS: Record<string, string[]> = {
  survey: ['send', 'list'], outpost: ['build', 'list'], fleet: ['list', 'buy', 'hauler', 'probe'], market: ['sell', 'all'],
  queue: ['haul', 'remove', 'clear'],
  finance: ['loan', 'repay'], messages: ['read'], company: ['found'], run: Object.keys(APPS), open: [...PANELS],
};

export function Portal({ onLogout }: { onLogout: () => void }) {
  const [state, setState] = useState<GameState | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [panel, setPanel] = useState<Panel>('overview');
  const [lines, setLines] = useState<ConsoleLine[]>([
    { kind: 'sys', text: 'ENTERPRISE PORTAL v1.0. Type "help" for commands. Alt+1..7 switches panels, Esc focuses this prompt.' },
  ]);
  const [crt, setCrt] = useState(() => localStorage.getItem('enterprise.crt') !== 'off');
  const seenMsg = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const print = useCallback((kind: ConsoleLine['kind'], ...text: string[]) => {
    setLines((l) => [...l, ...text.map((t) => ({ kind, text: t }))].slice(-500));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      setOffset(s.serverNow - Date.now());
      setState(s);
      const msgs = s.company?.messages ?? [];
      const maxId = msgs[0]?.id ?? 0;
      if (seenMsg.current !== null) {
        const fresh = msgs.filter((m) => m.id > seenMsg.current!).reverse();
        if (fresh.length) print('sys', ...fresh.map((m) => `[inbox] ${m.subject}`));
      }
      seenMsg.current = Math.max(seenMsg.current ?? 0, maxId);
    } catch (e) {
      if (e instanceof Unauthorized) onLogout();
    }
  }, [onLogout, print]);

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 2000);
    const clock = setInterval(() => setNow(Date.now()), 250);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, [refresh]);

  const run = useCallback(async (line: string) => {
    print('in', line);
    const [name, arg] = line.trim().split(/\s+/);
    if (name === 'clear') return setLines([]);
    if (name === 'open' || name === 'run') {
      const target = name === 'run' ? APPS[arg ?? ''] : (PANELS as readonly string[]).includes(arg ?? '') ? (arg as Panel) : undefined;
      if (!target) return print('err', `usage: ${name === 'run' ? `run <${Object.keys(APPS).join('|')}>` : `open <${PANELS.join('|')}>`}`);
      setPanel(target);
      return print('out', name === 'run' ? `Launching ${arg}...` : `Opened ${target}.`);
    }
    try {
      const r = await api.command(line);
      print(r.ok ? 'out' : 'err', ...r.output);
    } catch (e) {
      if (e instanceof Unauthorized) return onLogout();
      print('err', `!! ${(e as Error).message}`);
    }
    await refresh();
  }, [print, refresh, onLogout]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && /^Digit[1-7]$/.test(e.code)) {
        e.preventDefault();
        setPanel(PANELS[Number(e.code.slice(5)) - 1]!);
      } else if (e.key === 'Escape') {
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handles = useMemo(() => {
    const c = state?.company;
    if (!c) return [];
    return [
      ...c.ships.map((s) => s.handle), ...c.outposts.map((o) => o.handle), ...c.stations.map((s) => s.handle),
      ...c.worlds.map((w) => w.name), ...c.worlds.flatMap((w) => w.deposits.map((d) => d.handle)), ...COMMODITY_IDS,
    ];
  }, [state]);

  const complete = useCallback((line: string) => {
    const parts = line.split(' ');
    const token = parts[parts.length - 1] ?? '';
    const comma = token.lastIndexOf(',');
    const head = comma >= 0 ? token.slice(0, comma + 1) : '';
    const last = token.slice(comma + 1);
    const pool = parts.length === 1
      ? [...COMMANDS, ...CLIENT_COMMANDS].map((c) => c.name)
      : [...(SUBCOMMANDS[parts[0]!] ?? []), ...(['help'].includes(parts[0]!) ? COMMANDS.map((c) => c.name) : handles)];
    const options = [...new Set(pool.filter((p) => p.toLowerCase().startsWith(last.toLowerCase())))];
    if (!options.length) return { line, options: [] };
    let prefix = options[0]!;
    for (const o of options) while (!o.toLowerCase().startsWith(prefix.toLowerCase())) prefix = prefix.slice(0, -1);
    const done = options.length === 1;
    parts[parts.length - 1] = head + (done ? options[0]! : prefix.length >= last.length ? prefix : last);
    // After an outpost, leave room to type a comma for another stop.
    const space = done && !options[0]!.startsWith('outpost-');
    return { line: parts.join(' ') + (space ? ' ' : ''), options };
  }, [handles]);

  async function logout() {
    await api.logout().catch(() => {});
    onLogout();
  }

  const serverNow = now + offset;
  const c = state?.company ?? null;
  const unread = c?.messages.filter((m) => !m.read).length ?? 0;
  const props = c ? { c, now: serverNow, scale: state!.timeScale, run } : null;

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
        {state && state.timeScale !== 1 && <span className="dim">x{state.timeScale} time</span>}
        <button className="btn link" onClick={() => { setCrt(!crt); localStorage.setItem('enterprise.crt', crt ? 'off' : 'on'); }}>crt:{crt ? 'on' : 'off'}</button>
        <button className="btn link" onClick={logout}>logout</button>
      </header>
      <nav className="menu">
        {PANELS.map((p, i) => (
          <button key={p} className={`menu-item ${panel === p ? 'active' : ''}`} onClick={() => setPanel(p)} disabled={!c}>
            <span className="dim">{i + 1}</span> {p.toUpperCase()}{p === 'messages' && unread ? ` (${unread})` : ''}
          </button>
        ))}
      </nav>
      <main className="main">
        {!state ? <p>LOADING<span className="cursor" /></p> : !props ? <Founding state={state} run={run} /> : (
          <>
            {panel === 'overview' && <Overview {...props} />}
            {panel === 'fleet' && <Fleet {...props} />}
            {panel === 'sites' && <Sites {...props} />}
            {panel === 'survey' && <Survey {...props} />}
            {panel === 'market' && <Market {...props} />}
            {panel === 'finance' && <Finance {...props} />}
            {panel === 'messages' && <Messages {...props} />}
          </>
        )}
      </main>
      <aside className="feed">
        <div className="feed-title">── FEED ──</div>
        {c?.messages.slice(0, 25).map((m) => (
          <div key={m.id} className={`feed-item k-${m.kind} ${m.read ? 'read' : ''}`} onClick={() => setPanel('messages')}>
            <span className="dim">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> {m.subject}
          </div>
        ))}
      </aside>
      <Terminal lines={lines} onSubmit={run} complete={complete} inputRef={inputRef} />
    </div>
  );
}
