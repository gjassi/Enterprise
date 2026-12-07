import { useEffect, useState } from 'react';
import { COMMODITIES, COSTS, SHIP_CLASSES, type CompanyView, type GameState } from '@enterprise/shared';
import { Box, Btn, bar, cr, gameDur, realDur } from './ui';
import { ShipPanel } from '../ships/ShipPanel';
import { openApp } from '../os/store';

export interface PanelProps { c: CompanyView; now: number; scale: number; run: (cmd: string) => void }

const idle = (c: CompanyView, cls: 'hauler' | 'probe') => c.ships.find((s) => s.class === cls && s.status === 'idle');
const eta = (endAt: number, now: number, scale: number) => `${gameDur(endAt - now, scale)}${scale !== 1 ? ` (${realDur(endAt - now)})` : ''}`;

function JobList({ c, now, scale }: Omit<PanelProps, 'run'>) {
  if (!c.jobs.length) return <p className="dim">No running jobs. Idle hands, idle balance sheets.</p>;
  return (
    <table>
      <tbody>
        {c.jobs.map((j) => {
          const frac = (now - j.startAt) / Math.max(1, j.endAt - j.startAt);
          return (
            <tr key={j.id}>
              <td className="em">{j.actor}</td>
              <td>{j.summary}</td>
              <td className="dim">{bar(frac, 16)}</td>
              <td>ETA {eta(j.endAt, now, scale)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Two clicks: the first prints what would be lost, the second (within 8 s) confirms. */
function DissolveButton({ run }: { run: (cmd: string) => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 8000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed
    ? <Btn kind="danger" onClick={() => { setArmed(false); run('company dissolve confirm'); }}>CONFIRM DISSOLVE</Btn>
    : <Btn kind="warn" onClick={() => { setArmed(true); run('company dissolve'); }} title="Close this company for good and start over">DISSOLVE</Btn>;
}

export function Overview({ c, now, scale, run }: PanelProps) {
  const unread = c.messages.filter((m) => !m.read);
  return (
    <div className="stack">
      {c.insolventSince && c.insolvencyDeadline && (
        <Box title="!! OVERDRAFT" className="danger">
          <p>Balance {cr(c.credits)} is below your credit limit of {cr(-c.creditLimit)}.</p>
          <p>Liquidation in <span className="em">{eta(c.insolvencyDeadline, now, scale)}</span> unless restored. Sell cargo or draw a loan.</p>
        </Box>
      )}
      <Box title="COMPANY" actions={<DissolveButton run={run} />}>
        <table>
          <tbody>
            <tr><td>Name</td><td className="em">{c.name}</td><td>System</td><td className="em">{c.systemName}</td></tr>
            <tr><td>Credits</td><td className={c.credits < 0 ? 'warn' : 'em'}>{cr(c.credits)}</td><td>Debt</td><td>{cr(c.debt)}</td></tr>
            <tr><td>Net worth</td><td className="em">{cr(c.netWorth)}</td><td>Rating</td><td className="em">{c.rating} <span className="dim">(limit {cr(c.creditLimit)})</span></td></tr>
            <tr><td>Daily costs</td><td className="warn">{cr(c.dailyCosts.total)}</td><td>Next bill</td><td>{eta(c.nextBillingAt, now, scale)}</td></tr>
          </tbody>
        </table>
      </Box>
      <Box title="RUNNING JOBS"><JobList c={c} now={now} scale={scale} /></Box>
      <Box title="OUTPOSTS">
        {c.outposts.length ? (
          <table><tbody>
            {c.outposts.map((o) => (
              <tr key={o.handle}>
                <td className="em">{o.handle}</td><td>{o.deposit}</td><td>{o.resource}</td><td>{o.status}</td>
                <td className="dim">{bar(o.storage / o.capacity, 16)}</td><td>{o.storage}/{o.capacity}</td>
              </tr>
            ))}
          </tbody></table>
        ) : <p className="dim">None yet. Survey a world, claim a deposit, then build.</p>}
      </Box>
      <Box title={`INBOX: ${unread.length} UNREAD`} actions={unread.length > 0 && <Btn onClick={() => run('messages read')}>MARK READ</Btn>}>
        {unread.slice(0, 5).map((m) => <p key={m.id} className={`k-${m.kind}`}>* {m.subject}</p>)}
        {!unread.length && <p className="dim">All caught up. HR is thrilled.</p>}
      </Box>
    </div>
  );
}

/** Survey panel doubles as the Starmap app. */
export function Survey({ c, now, scale, run }: PanelProps) {
  const probe = idle(c, 'probe');
  const scanning = new Map(c.jobs.filter((j) => j.type === 'survey').map((j) => [j.summary.replace('Scanning ', ''), j]));
  const maxD = Math.max(...c.worlds.map((w) => w.distance), ...c.stations.map((s) => s.distance)) + 0.3;
  const width = 64;
  const map = Array.from({ length: width }, () => '-');
  map[0] = '*';
  const marks: { pos: number; label: string }[] = [];
  c.worlds.forEach((w, i) => {
    const pos = Math.round((w.distance / maxD) * (width - 1));
    map[pos] = w.surveyed ? 'O' : 'o';
    marks.push({ pos, label: String(i + 1) });
  });
  c.stations.forEach((s) => {
    const pos = Math.round((s.distance / maxD) * (width - 1));
    map[pos] = '#';
    marks.push({ pos, label: s.handle === 'station-alpha' ? 'A' : 'B' });
  });
  const labels = Array.from({ length: width }, () => ' ');
  marks.forEach((m) => (labels[m.pos] = m.label));

  return (
    <div className="stack">
      <Box title={`STARMAP: ${c.systemName}`}>
        <pre className="starmap">{map.join('')}{'\n'}{labels.join('')}</pre>
        <p className="dim">* star   o world   O surveyed   # station (A alpha, B beta)   distance increases to the right</p>
      </Box>
      <Box title="WORLDS" actions={<span className="dim">probe: {probe ? probe.handle : 'all busy'}</span>}>
        <table>
          <thead><tr><th>#</th><th>WORLD</th><th>TYPE</th><th>DIST</th><th>HAZARD</th><th>DEPOSITS</th><th>COST</th><th></th></tr></thead>
          <tbody>
            {c.worlds.map((w, i) => {
              const job = scanning.get(w.name);
              return (
                <tr key={w.name}>
                  <td className="dim">{i + 1}</td>
                  <td className="em">{w.name}</td>
                  <td>{w.type}</td>
                  <td>{w.distance.toFixed(2)} AU</td>
                  <td>{w.hazard ? `${'!'.repeat(w.hazard)}${'.'.repeat(5 - w.hazard)}` : '?'}</td>
                  <td>{w.surveyed ? w.deposits.length : '?'}</td>
                  <td>{cr(COSTS.surveyBase + COSTS.surveyPerAu * w.distance)}</td>
                  <td>
                    {job ? <span className="dim">scanning… {eta(job.endAt, now, scale)}</span> : (
                      <Btn disabled={!probe} onClick={() => run(`survey send ${probe!.handle} ${w.name}`)}>{w.surveyed ? 'RESCAN' : 'SCAN'}</Btn>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Box>
    </div>
  );
}

export function Sites({ c, run }: PanelProps) {
  const hauler = idle(c, 'hauler');
  const deposits = c.worlds.flatMap((w) => w.deposits.map((d) => ({ ...d, world: w })));
  return (
    <div className="stack">
      <Box title="OUTPOSTS" actions={<span className="dim">hauler: {hauler ? hauler.handle : 'all busy'}</span>}>
        {c.outposts.length ? (
          <table>
            <thead><tr><th>OUTPOST</th><th>DEPOSIT</th><th>STATUS</th><th>STORAGE</th><th>YIELD/DAY</th><th>HAUL TO</th></tr></thead>
            <tbody>
              {c.outposts.map((o) => (
                <tr key={o.handle}>
                  <td className="em">{o.handle}</td>
                  <td>{o.deposit} <span className="dim">{o.resource}</span></td>
                  <td>{o.status}</td>
                  <td>{bar(o.storage / o.capacity, 12)} {o.storage}</td>
                  <td>{o.yieldPerDay || '-'}</td>
                  <td>
                    {c.stations.filter((s) => s.prices.some((p) => p.commodity === o.resource)).map((s) => (
                      <Btn key={s.handle} disabled={!hauler || o.status !== 'active'} onClick={() => run(`haul ${hauler!.handle} ${o.handle} ${s.handle}`)}>
                        {s.handle.replace('station-', '')}
                      </Btn>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="dim">No outposts yet.</p>}
      </Box>
      <Box title="SURVEYED DEPOSITS">
        {deposits.length ? (
          <table>
            <thead><tr><th>DEPOSIT</th><th>RESOURCE</th><th>EST. RICHNESS</th><th>HAZARD</th><th>STATUS</th><th></th></tr></thead>
            <tbody>
              {deposits.map((d) => (
                <tr key={d.handle}>
                  <td className="em">{d.handle}</td>
                  <td>{d.resource ? COMMODITIES[d.resource].name : '?'}</td>
                  <td>~{d.estimate?.toFixed(2)} <span className="dim">±{Math.round((d.margin ?? 0) * 100)}%</span></td>
                  <td>{d.world.hazard}/5</td>
                  <td>{d.outpost ?? (d.claimed ? 'claimed' : 'open')}</td>
                  <td>
                    {!d.claimed && <Btn onClick={() => run(`claim ${d.handle}`)}>CLAIM {cr(COSTS.claimFee)}</Btn>}
                    {d.claimed && !d.outpost && <Btn onClick={() => run(`outpost build ${d.handle}`)}>BUILD {cr(COSTS.outpostBuild)}</Btn>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="dim">No scan reports yet. Send a probe from the Survey panel.</p>}
      </Box>
    </div>
  );
}

/** Fleet panel doubles as the Fleet monitor app. */
export function Fleet({ c, now, scale, run }: PanelProps) {
  const jobFor = (h: string) => c.jobs.find((j) => j.actor === h);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = c.ships.find((s) => s.handle === picked && s.parts.length) ?? c.ships.find((s) => s.parts.length);
  return (
    <div className="stack">
      <Box title="FLEET" actions={<>
        <Btn onClick={() => run('fleet buy hauler')}>BUY HAULER {cr(SHIP_CLASSES.hauler.price)}</Btn>
        <Btn onClick={() => run('fleet buy probe')}>BUY PROBE {cr(SHIP_CLASSES.probe.price)}</Btn>
      </>}>
        <table>
          <thead><tr><th>SHIP</th><th>CLASS</th><th>STATUS</th><th>LOCATION</th><th>CARGO</th><th>COND.</th><th>CURRENT JOB</th></tr></thead>
          <tbody>
            {c.ships.map((s) => {
              const j = jobFor(s.handle);
              return (
                <tr key={s.handle} className={`${s.parts.length ? 'pick' : ''} ${shown?.handle === s.handle ? 'picked' : ''}`}
                  onClick={s.parts.length ? () => setPicked(s.handle) : undefined} title={s.parts.length ? 'Show blueprint' : undefined}>
                  <td className="em">{shown?.handle === s.handle ? '> ' : ''}{s.handle}</td>
                  <td>{s.className}</td>
                  <td className={s.status === 'busy' ? 'em' : 'dim'}>{s.status}</td>
                  <td>{s.location}</td>
                  <td>{s.class !== 'hauler' ? '-' : s.cargo.length ? s.cargo.map((x) => `${x.qty} ${x.commodity}`).join(', ') : `0/${s.capacity}`}</td>
                  <td>{s.condition}%</td>
                  <td>{j ? `${j.summary}, ETA ${eta(j.endAt, now, scale)}` : '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Box>
      {shown && (
        <Box title={`${shown.handle.toUpperCase()} · ${shown.className.toUpperCase()}`} actions={<Btn onClick={() => openApp('drydock')}>OPEN IN DRYDOCK</Btn>}>
          <ShipPanel ship={shown} job={jobFor(shown.handle)} run={run} />
        </Box>
      )}
      <Box title="ALL RUNNING JOBS"><JobList c={c} now={now} scale={scale} /></Box>
    </div>
  );
}

/** Market panel doubles as the Market ticker app. */
export function Market({ c, run }: PanelProps) {
  return (
    <div className="stack">
      {c.stations.map((s) => (
        <Box key={s.handle} title={`${s.handle.toUpperCase()}: ${s.name} · ${s.distance} AU`}>
          <table>
            <thead><tr><th>COMMODITY</th><th>PRICE</th><th>BASE</th><th>CAP LEFT TODAY</th><th>YOUR HOLD</th><th>EVENT</th><th></th></tr></thead>
            <tbody>
              {s.prices.map((p) => {
                const held = s.inventory.find((i) => i.commodity === p.commodity)?.qty ?? 0;
                return (
                  <tr key={p.commodity}>
                    <td className="em">{COMMODITIES[p.commodity].name}</td>
                    <td className={p.price > p.basePrice ? 'up' : p.price < p.basePrice ? 'warn' : ''}>{cr(p.price)}</td>
                    <td className="dim">{cr(p.basePrice)}</td>
                    <td>{p.capRemaining}</td>
                    <td>{held || '-'}</td>
                    <td className={p.event ? 'warn' : ''}>{p.event ?? ''}</td>
                    <td>{held > 0 && <Btn disabled={p.capRemaining <= 0} onClick={() => run(`market sell ${p.commodity} all ${s.handle}`)}>SELL ALL ≈{cr(Math.min(held, p.capRemaining) * p.price)}</Btn>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
      ))}
    </div>
  );
}

/** Finance panel doubles as the Ledger app. */
export function Finance({ c, now, scale, run }: PanelProps) {
  const [amount, setAmount] = useState(5000);
  return (
    <div className="stack">
      <Box title="FINANCE">
        <table><tbody>
          <tr><td>Credits</td><td className="em">{cr(c.credits)}</td><td>Rating</td><td className="em">{c.rating}</td></tr>
          <tr><td>Debt</td><td>{cr(c.debt)}</td><td>Credit limit</td><td>{cr(c.creditLimit)}</td></tr>
          <tr><td>Net worth</td><td className="em">{cr(c.netWorth)}</td><td>Next billing</td><td>{eta(c.nextBillingAt, now, scale)}</td></tr>
          <tr><td>Daily costs</td><td colSpan={3}>wages {cr(c.dailyCosts.wages)} + upkeep {cr(c.dailyCosts.upkeep)} + interest {cr(c.dailyCosts.interest)} = <span className="warn">{cr(c.dailyCosts.total)}</span></td></tr>
        </tbody></table>
        <div className="row">
          <span>AMOUNT&gt; </span>
          <input className="num" type="number" step={1000} min={0} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          <Btn onClick={() => run(`finance loan ${amount}`)}>BORROW</Btn>
          <Btn onClick={() => run(`finance repay ${amount}`)}>REPAY</Btn>
        </div>
      </Box>
      <Box title="LOANS">
        {c.loans.length ? (
          <table><tbody>{c.loans.map((l) => <tr key={l.id}><td>#{l.id}</td><td>{cr(l.principal)}</td><td>{(l.dailyRate * 100).toFixed(1)}% / day</td></tr>)}</tbody></table>
        ) : <p className="dim">Debt-free. Your loan officer is sad.</p>}
      </Box>
      <Box title="LEDGER">
        <table><tbody>
          {c.ledger.map((l, i) => (
            <tr key={i}>
              <td className="dim">{new Date(l.at).toLocaleTimeString()}</td>
              <td className={l.amount >= 0 ? 'up' : 'warn'}>{l.amount >= 0 ? '+' : ''}{l.amount.toLocaleString('en-US')}</td>
              <td>{l.reason}</td>
            </tr>
          ))}
        </tbody></table>
      </Box>
    </div>
  );
}

export function Messages({ c, run }: PanelProps) {
  const [open, setOpen] = useState<number | null>(c.messages[0]?.id ?? null);
  return (
    <Box title="MESSAGES" actions={<Btn onClick={() => run('messages read')}>MARK ALL READ</Btn>}>
      {c.messages.map((m) => (
        <div key={m.id} className="msg">
          <button className={`msg-head k-${m.kind}`} onClick={() => setOpen(open === m.id ? null : m.id)}>
            {m.read ? ' ' : '*'} {new Date(m.at).toLocaleTimeString()} [{m.kind.toUpperCase()}] {m.subject}
          </button>
          {open === m.id && <pre className="msg-body">{m.body}</pre>}
        </div>
      ))}
    </Box>
  );
}

export function Founding({ state, run }: { state: GameState; run: (cmd: string) => void }) {
  const [name, setName] = useState('');
  return (
    <div className="stack">
      <Box title="INCORPORATION OFFICE">
        <p>Welcome, operator {state.user.email}. You have no active company.</p>
        <p className="dim">Leave the name blank and the Naming Committee will pick something suitably corporate.</p>
        <div className="row">
          <span>COMPANY NAME&gt; </span>
          <input className="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run(`company found ${name}`)} />
          <Btn onClick={() => run(`company found ${name}`)}>FOUND COMPANY</Btn>
        </div>
      </Box>
      {state.history.length > 0 && (
        <Box title="HALL OF FAILURES">
          <table><tbody>
            {state.history.map((h, i) => (
              <tr key={i}><td className="em">{h.companyName}</td><td>peak {cr(h.peakNetWorth)}</td><td className="dim">{h.cause}</td></tr>
            ))}
          </tbody></table>
        </Box>
      )}
    </div>
  );
}
