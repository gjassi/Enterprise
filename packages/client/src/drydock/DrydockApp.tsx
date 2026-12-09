import { useCallback, useEffect, useState } from 'react';
import { band, type GameState } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { api, Unauthorized } from '../enterprise/api';
import { ShipPanel } from '../ships/ShipPanel';

const POLL_MS = 3000;

/**
 * Drydock: the fleet's blueprints at full size. Reads the same game state as
 * the terminal and services ships with the same commands, so the two never
 * disagree. Polls only while the window is in use.
 */
export function DrydockApp({ active }: AppProps) {
  const [state, setState] = useState<GameState | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [out, setOut] = useState<{ ok: boolean; lines: string[] } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setError('');
    } catch (e) {
      if (!(e instanceof Unauthorized)) setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [active, refresh]);

  const run = useCallback(async (line: string) => {
    try {
      const r = await api.command(line);
      setOut({ ok: r.ok, lines: [`> ${line}`, ...r.output] });
    } catch (e) {
      setOut({ ok: false, lines: [`> ${line}`, `!! ${(e as Error).message}`] });
    }
    refresh();
  }, [refresh]);

  const c = state?.company;
  if (!state) return <div className="ent drydock dd-center"><p className="dim">{error || 'Contacting the yard...'}</p></div>;
  if (!c) return <div className="ent drydock dd-center"><p className="dim">No company, no ships. Found one in the Enterprise Terminal.</p></div>;

  const fleet = c.ships.filter((s) => s.parts.length);
  const ship = fleet.find((s) => s.handle === picked) ?? fleet[0];
  const jobFor = (h: string) => c.jobs.find((j) => j.actor === h);

  return (
    <div className="ent drydock">
      <nav className="dd-list" aria-label="Ships">
        <div className="dd-head dim">DRYDOCK · {c.name.toUpperCase()}</div>
        {fleet.map((s) => (
          <button key={s.handle} className={`dd-ship ${s === ship ? 'active' : ''}`} onClick={() => setPicked(s.handle)} aria-current={s === ship}>
            <span className="em">{s.handle}</span>
            <span className={`sd-text-${band(s.condition)}`}>{s.condition}%</span>
            <span className="dim dd-sub">{jobFor(s.handle)?.type === 'service' ? 'in the yard' : s.status === 'busy' ? 'in transit' : `at ${s.location}`}</span>
          </button>
        ))}
        {!fleet.length && <p className="dim">No haulers.</p>}
      </nav>
      <main className="dd-main">
        {ship ? <ShipPanel key={ship.handle} ship={ship} job={jobFor(ship.handle)} run={run} /> : <p className="dim">Buy a hauler to see it here.</p>}
        {out && (
          <pre className={`dd-out ${out.ok ? '' : 'warn'}`} aria-live="polite">{out.lines.join('\n')}</pre>
        )}
      </main>
    </div>
  );
}
