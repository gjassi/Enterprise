import { useState } from 'react';
import {
  PARTS, SERVICE_ACTIONS, band, effects, impact, isStationHandle, quote,
  type JobView, type PartId, type ServiceAction, type ShipView,
} from '@enterprise/shared';
import { ShipDiagram } from './ShipDiagram';

const cr = (n: number) => `CR ${Math.round(n).toLocaleString('en-US')}`;
/** Game minutes -> "2h30m". */
const dur = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
};

/** A text gauge like the rest of the terminal: [#######...]. */
function Gauge({ value, max = 100, width = 16 }: { value: number; max?: number; width?: number }) {
  const filled = Math.round((Math.max(0, value) / 100) * width);
  const cap = Math.round((max / 100) * width);
  return (
    <span className={`sd-gauge sd-${band(value)}`} aria-hidden="true">
      [<span className="on">{'#'.repeat(filled)}</span>{'.'.repeat(Math.max(0, cap - filled))}<span className="gone">{'x'.repeat(width - cap)}</span>]
    </span>
  );
}

/**
 * One ship: blueprint, overall condition, what wear is doing now, and service
 * buttons with live prices. `run` sends a console command; both hosts (the
 * Fleet panel and Drydock) use the same commands a player could type.
 */
export function ShipPanel({ ship, job, run }: { ship: ShipView; job?: JobView; run: (cmd: string) => void }) {
  const [selected, setSelected] = useState<PartId | null>(null);
  const docked = ship.status === 'idle' && isStationHandle(ship.location);
  const parts = Object.fromEntries(ship.parts.map((p) => [p.id, p]));
  const fx = effects(parts);
  const sel = selected ? ship.parts.find((p) => p.id === selected) : undefined;
  const inYard = job?.type === 'service';

  if (!ship.parts.length) return <p className="dim">{ship.handle} ({ship.className}) has no serviceable parts yet.</p>;

  const allQuote = (action: ServiceAction) => {
    const qs = ship.parts.map((p) => quote(action, p.id, p)).filter((q) => !('refused' in q));
    return qs.length ? { cost: qs.reduce((a, q) => a + ('cost' in q ? q.cost : 0), 0), minutes: qs.reduce((a, q) => a + ('minutes' in q ? q.minutes : 0), 0) } : null;
  };
  const why = docked ? '' : ship.status === 'busy' ? `${ship.handle} is busy` : `${ship.handle} must be docked at a station`;

  return (
    <div className="sp">
      <ShipDiagram ship={ship} selected={selected} onSelect={setSelected}
        title={inYard ? 'IN THE YARD' : ship.status === 'busy' ? 'IN TRANSIT' : fx.grounded.length ? 'GROUNDED' : undefined} />

      <div className="sp-summary">
        <span>OVERALL <Gauge value={ship.condition} /> <span className={`sd-text-${band(ship.condition)}`}>{ship.condition}% {band(ship.condition)}</span></span>
        <span className="dim">{job ? job.summary : `${ship.status} at ${ship.location}`}</span>
      </div>
      <div className="sp-fx dim">
        legs x{fx.time} · fuel x{fx.fuel} · usable hold {Math.floor(ship.capacity * fx.capacity)}/{ship.capacity}
        {fx.grounded.length > 0 && <span className="sd-text-failed"> · GROUNDED ({fx.grounded.join(', ')})</span>}
      </div>

      <table className="sp-table">
        <thead>
          <tr><th>PART</th><th>CONDITION</th><th>MAX</th><th>NOW</th>{SERVICE_ACTIONS.map((a) => <th key={a}>{a.toUpperCase()}</th>)}</tr>
        </thead>
        <tbody>
          {ship.parts.map((p) => (
            <tr key={p.id} className={selected === p.id ? 'sel' : ''} onClick={() => setSelected(selected === p.id ? null : p.id)}>
              <td className="em">{PARTS[p.id].name}</td>
              <td><Gauge value={p.c} max={p.max} width={10} /> {p.c}%</td>
              <td className={p.max < 100 ? 'warn' : 'dim'}>{p.max}%</td>
              <td className={impact(p.id, p.c) ? 'warn' : 'dim'}>{impact(p.id, p.c) ?? '-'}</td>
              {SERVICE_ACTIONS.map((a) => {
                const q = quote(a, p.id, p);
                if ('refused' in q) return <td key={a} className="dim" title={q.refused}>-</td>;
                return (
                  <td key={a}>
                    <button className="btn" disabled={!docked} title={why || `${a} ${PARTS[p.id].name.toLowerCase()}: ${p.c}% -> ${q.after.c}%${q.after.max !== p.max ? `, max ${p.max}% -> ${q.after.max}%` : ''}`}
                      onClick={(e) => { e.stopPropagation(); run(`${a} ${ship.handle} ${p.id}`); }}>
                      [{cr(q.cost)} · {dur(q.minutes)}]
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="sp-actions">
        {(['repair', 'restore'] as const).map((a) => {
          const q = allQuote(a);
          return (
            <button key={a} className="btn" disabled={!docked || !q} title={why || (q ? '' : `nothing needs a ${a}`)} onClick={() => run(`${a} ${ship.handle} all`)}>
              [{a.toUpperCase()} ALL{q ? ` ${cr(q.cost)} · ${dur(q.minutes)}` : ''}]
            </button>
          );
        })}
        {!docked && <span className="dim">{why}.</span>}
      </div>

      <p className="sp-help dim">
        {sel
          ? <><span className="em">{PARTS[sel.id].name}</span>: {PARTS[sel.id].role} {PARTS[sel.id].effect}</>
          : 'Select a part for what it does. Repair is cheap but lowers the max a little each time; restore returns to the max; replace fits a new part.'}
      </p>
    </div>
  );
}
