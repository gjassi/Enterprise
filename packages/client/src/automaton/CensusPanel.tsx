import {
  censusReport, censusResonance, censusSweep, populationAt, type CensusEconomy, type Cycle,
} from '@enterprise/shared';

/*
 * The economics of a plot: when the census counts, what it pays and what the
 * plot costs, worked out from the start pattern's cycle (shared/automaton.ts).
 */

export type Analysis = { state: 'pending' } | { state: 'none'; maxGen: number } | { state: 'error'; message: string } | { state: 'done'; cycle: Cycle };

interface Props {
  analysis: Analysis;
  economy: CensusEconomy;
  onEconomy: (e: CensusEconomy) => void;
}

const SWEEP_MAX = 32;
const fmt = (n: number, d = 1) => (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 }) : '—');

export function CensusPanel({ analysis, economy: e, onEconomy }: Props) {
  const field = (key: keyof CensusEconomy, label: string, opts: { min: number; step: number; title?: string }) => (
    <label className="am-field" title={opts.title}>
      <span>{label}</span>
      <input
        type="number" min={opts.min} step={opts.step} value={e[key]}
        onChange={(ev) => {
          const v = Number(ev.target.value);
          if (Number.isFinite(v) && v >= opts.min) onEconomy({ ...e, [key]: key === 'interval' || key === 'offset' ? Math.floor(v) : v });
        }}
      />
    </label>
  );

  return (
    <div className="am-census">
      <h3>CENSUS</h3>
      <div className="am-fields">
        {field('interval', 'Interval (ticks)', { min: 1, step: 1, title: 'A census every this many generations' })}
        {field('offset', 'Offset', { min: 0, step: 1, title: 'Ticks before the first census interval starts counting' })}
        {field('payPerCell', 'Pay / live cell (CC)', { min: 0, step: 0.01 })}
        {field('rentPerTick', 'Rent / tick (CC)', { min: 0, step: 0.01 })}
        {field('ticksPerHour', 'Ticks / hour', { min: 1, step: 1, title: 'How fast plots run in real time' })}
      </div>
      <Readouts analysis={analysis} economy={e} onEconomy={onEconomy} />
    </div>
  );
}

function Readouts({ analysis, economy: e, onEconomy }: Props) {
  if (analysis.state === 'pending') return <p className="am-dim">Analysing…</p>;
  if (analysis.state === 'error') return <p className="am-fault">{analysis.message}</p>;
  if (analysis.state === 'none') return <p className="am-dim">No repeat within {analysis.maxGen.toLocaleString('en-US')} generations: still evolving. Try a smaller plot or a torus.</p>;

  const c = analysis.cycle;
  const r = censusReport(c, e);
  const resonance = censusResonance(c, e.interval);
  const sweep = censusSweep(c, SWEEP_MAX, e.offset);
  const maxRes = Math.max(1, ...resonance);
  const maxTick = Math.max(1e-9, ...sweep.map((s) => s.perTick));
  const best = sweep.reduce((a, b) => (b.perTick > a.perTick ? b : a));

  return (
    <>
      <div className="am-stats">
        <span>TRANSIENT <strong>{c.transient}</strong></span>
        <span>PERIOD <strong>{c.period}</strong></span>
        <span>LIVE / CENSUS <strong>{fmt(r.perCensus)}</strong></span>
        <span>CENSUSES / H <strong>{fmt(r.censusesPerHour)}</strong></span>
        <span>GROSS / H <strong>{fmt(r.grossPerHour, 2)}</strong></span>
        <span>RENT / H <strong>{fmt(r.rentPerHour, 2)}</strong></span>
        <span className={r.netPerHour >= 0 ? 'am-pos' : 'am-neg'}>NET / H <strong>{fmt(r.netPerHour, 2)} CC</strong></span>
      </div>

      <Trace cycle={c} economy={e} />

      <h4>RESONANCE <span className="am-dim">live cells per census at each offset</span></h4>
      <div className="am-bars" role="list">
        {resonance.map((v, off) => (
          <button
            key={off} type="button" role="listitem" className={off === e.offset % c.period ? 'on' : ''}
            title={`offset ${off}: ${fmt(v)} live`} onClick={() => onEconomy({ ...e, offset: off })}
            style={{ height: `${Math.max(4, (v / maxRes) * 100)}%` }}
          />
        ))}
      </div>

      <h4>SWEEP <span className="am-dim">settled yield by interval (best: {best.interval})</span></h4>
      <table className="am-sweep">
        <thead><tr><th>Int.</th><th>Live / census</th><th>Live / tick</th></tr></thead>
        <tbody>
          {sweep.map((s) => (
            <tr key={s.interval} className={s.interval === e.interval ? 'on' : ''} onClick={() => onEconomy({ ...e, interval: s.interval })}>
              <td>{s.interval}</td>
              <td>{fmt(s.perCensus)}</td>
              <td><span className="am-bar" style={{ width: `${(s.perTick / maxTick) * 100}%` }} />{fmt(s.perTick, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Population over time from generation 0, with census ticks marked. */
function Trace({ cycle: c, economy: e }: { cycle: Cycle; economy: CensusEconomy }) {
  const len = Math.min(600, Math.max(120, c.transient + c.period * 3));
  const pops = Array.from({ length: len }, (_, t) => populationAt(c, t));
  const max = Math.max(1, ...pops);
  const W = 300, H = 70;
  const xs = (t: number) => (t / (len - 1)) * W;
  const ys = (p: number) => H - 2 - (p / max) * (H - 6);
  const path = pops.map((p, t) => `${t ? 'L' : 'M'}${xs(t).toFixed(1)},${ys(p).toFixed(1)}`).join('');
  const ticks: number[] = [];
  for (let t = e.offset + e.interval; t < len && ticks.length < 300; t += Math.max(1, e.interval)) ticks.push(t);
  return (
    <svg className="am-trace" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Population over time">
      {c.transient > 0 && <rect x={0} y={0} width={xs(Math.min(c.transient, len - 1))} height={H} className="am-transient" />}
      {ticks.map((t) => <line key={t} x1={xs(t)} x2={xs(t)} y1={0} y2={H} className="am-tick" />)}
      <path d={path} className="am-line" />
      <text x={W - 2} y={10} textAnchor="end" className="am-axis">{max}</text>
    </svg>
  );
}
