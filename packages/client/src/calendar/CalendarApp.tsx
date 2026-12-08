import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import {
  CAL_EVENTS, CAL_FIRST, CAL_LAST, CAL_STAR_NAMES, CAL_WHEELS, clampDay, dayName, dayToStars, eventsOn, starPlace, starsToDay, todayDay,
  type CalWheel,
} from '@enterprise/shared';
import type { AppProps } from '../os/apps';
import { SKY_H, SKY_W, arcs, decoys, notes, places, strings, type P } from './sky';
import './calendar.css';

const fmt = (d: number) => `Day ${d.toLocaleString('en-US')}`;

function Sigil({ kind, at, r }: { kind: CalWheel['sigil']; at: P; r: number }) {
  const { x, y } = at;
  switch (kind) {
    case 'tri': return <path d={`M${x} ${y - r} L${x + r * 0.9} ${y + r * 0.6} L${x - r * 0.9} ${y + r * 0.6} Z`} />;
    case 'dia': return <path d={`M${x} ${y - r} L${x + r} ${y} L${x} ${y + r} L${x - r} ${y} Z`} />;
    case 'ring': return <circle cx={x} cy={y} r={r * 0.85} />;
    case 'cross': return <path d={`M${x - r} ${y} H${x + r} M${x} ${y - r} V${y + r}`} />;
  }
}

/** The fixed backdrop: drawn once, never re-rendered. */
const Backdrop = memo(function Backdrop() {
  return (
    <g className="cal-backdrop">
      {arcs.map(({ a, b, c }, i) => <path key={`a${i}`} className="cal-arc" d={`M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`} />)}
      {strings.map(([a, b], i) => <line key={`s${i}`} className="cal-string" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
      {decoys.map((d, i) => <circle key={`d${i}`} className="cal-decoy" cx={d.x} cy={d.y} r={d.r} />)}
      {notes.map((n, i) => (
        <text key={`n${i}`} className="cal-note" x={n.x} y={n.y} transform={`rotate(${n.rot} ${n.x} ${n.y})`}>{n.text}</text>
      ))}
    </g>
  );
});

export function CalendarApp({ focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const today = useMemo(() => clampDay(todayDay()), []);
  const [day, setDay] = useState(today);
  const [picked, setPicked] = useState<(number | null)[]>(() => CAL_WHEELS.map(() => null));
  const [hover, setHover] = useState<{ w: number; k: number } | null>(null);
  const [met, setMet] = useState(false);

  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);

  const lit = dayToStars(day);
  const go = (d: number) => setDay(clampDay(d));

  function pick(w: number, k: number) {
    const next = picked.map((v, i) => (i === w ? (v === k ? null : k) : v));
    if (next.every((v) => v !== null)) {
      // The strings meet: that's a day.
      setPicked(next);
      setMet(true);
      setTimeout(() => {
        go(starsToDay(next as number[]));
        setPicked(CAL_WHEELS.map(() => null));
        setMet(false);
      }, 650);
    } else {
      setPicked(next);
    }
  }

  function onKey(e: RKeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(day - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(day + 1); }
    else if (e.key === 'Home' || e.key === 't') { e.preventDefault(); go(today); }
    else if (e.key === 'Escape' && picked.some((v) => v !== null)) { e.stopPropagation(); setPicked(CAL_WHEELS.map(() => null)); }
  }

  const litPts = lit.map((k, w) => places[w]![starPlace(w, k)]!);
  const pickPts = picked.map((k, w) => (k === null ? null : places[w]![starPlace(w, k)]!));
  const loose = picked.filter((v) => v === null).length;
  const events = eventsOn(day);
  const hoverText = hover ? `${CAL_STAR_NAMES[hover.w]![hover.k]} · ${CAL_WHEELS[hover.w]!.name}` : '';

  return (
    <div className="cal-app" ref={rootRef} tabIndex={0} onKeyDown={onKey}>
      <div className="cal-sky">
        <svg viewBox={`0 0 ${SKY_W} ${SKY_H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Calendar sky">
          <Backdrop />

          {/* The day's thread. */}
          <path className="cal-thread" d={`M${litPts.map((p) => `${p.x} ${p.y}`).join(' L')} Z`} />

          {/* What the operator has strung together so far. */}
          {pickPts.map((p, i) => {
            const q = pickPts[(i + 1) % pickPts.length];
            return p && q ? <line key={`p${i}`} className={`cal-pickline${met ? ' met' : ''}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} /> : null;
          })}

          {CAL_WHEELS.map((w, wi) => (
            <g key={wi} className={`cal-wheel w${wi}`}>
              {CAL_STAR_NAMES[wi]!.map((name, k) => {
                const at = places[wi]![starPlace(wi, k)]!;
                const isLit = lit[wi] === k;
                const isPicked = picked[wi] === k;
                return (
                  <g key={k} className={`cal-star${isLit ? ' lit' : ''}${isPicked ? ' picked' : ''}`}
                    onClick={() => pick(wi, k)}
                    onPointerEnter={() => setHover({ w: wi, k })} onPointerLeave={() => setHover(null)}>
                    <circle className="cal-hit" cx={at.x} cy={at.y} r={14} />
                    {isPicked && <circle className="cal-halo" cx={at.x} cy={at.y} r={12} />}
                    <Sigil kind={w.sigil} at={at} r={isLit ? 7 : 5} />
                    <text className="cal-name" x={at.x + 9} y={at.y - 7}>{name}</text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        <div className="cal-status">
          <span>{hoverText || (met ? 'The strings meet.' : loose < CAL_WHEELS.length ? `${loose} thread${loose === 1 ? '' : 's'} loose` : ' ')}</span>
          {loose < CAL_WHEELS.length && !met && <button className="cal-link" onClick={() => setPicked(CAL_WHEELS.map(() => null))}>untie</button>}
        </div>
      </div>

      <aside className="cal-side">
        <div className="cal-kicker">CALENDAR</div>
        <div className="cal-day">{fmt(day)}</div>
        <div className="cal-dayname">{dayName(day)}</div>
        {day === today && <div className="cal-today">Today</div>}

        <div className="cal-nav">
          <button className="cos-btn" onClick={() => go(day - 1)} disabled={day <= CAL_FIRST} aria-label="Previous day">‹</button>
          <button className="cos-btn" onClick={() => go(today)} disabled={day === today}>Today</button>
          <button className="cos-btn" onClick={() => go(day + 1)} disabled={day >= CAL_LAST} aria-label="Next day">›</button>
        </div>

        <h3>On this day</h3>
        {events.length ? events.map((e) => (
          <div key={e.title} className="cal-event"><strong>{e.title}</strong><p>{e.note}</p></div>
        )) : <p className="cal-dim">Nothing recorded.</p>}

        <h3>Marked days</h3>
        <ul className="cal-marks">
          {CAL_EVENTS.map((e) => (
            <li key={e.day}>
              <button className={e.day === day ? 'on' : ''} onClick={() => go(e.day)}>
                <span>{e.day.toLocaleString('en-US')}</span>{e.title}
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
