import {
  memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent,
} from 'react';
import {
  CAL_EVENTS, CAL_FIRST, CAL_LAST, CAL_STAR_NAMES, CAL_WHEELS, clampDay, dayName, dayToStars, eventsOn, starsToDay, todayDay,
  type CalWheel,
} from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { N_STARS, SKY_H, SKY_W, arcs, decoys, farArcs, farNotes, farStars, farStrings, notes, starNode, strings, tethers } from './sky';
import { SkyMotion } from './motion';
import './calendar.css';

const fmt = (d: number) => `Day ${d.toLocaleString('en-US')}`;

/** A wheel's mark, drawn about the origin (its group is moved by the sky). */
function Sigil({ kind, r }: { kind: CalWheel['sigil']; r: number }) {
  const x = 0, y = 0;
  switch (kind) {
    case 'tri': return <path d={`M${x} ${y - r} L${x + r * 0.9} ${y + r * 0.6} L${x - r * 0.9} ${y + r * 0.6} Z`} />;
    case 'dia': return <path d={`M${x} ${y - r} L${x + r} ${y} L${x} ${y + r} L${x - r} ${y} Z`} />;
    case 'ring': return <circle cx={x} cy={y} r={r * 0.85} />;
    case 'cross': return <path d={`M${x - r} ${y} H${x + r} M${x} ${y - r} V${y + r}`} />;
  }
}

/** The backdrop: drawn once and never re-rendered; the sky moves it. */
const Backdrop = memo(function Backdrop({ motion }: { motion: SkyMotion }) {
  const e = motion.els;
  return (
    <g className="cal-backdrop">
      <g className="cal-far">
        {farArcs.map(({ a, b, c }, i) => <path key={`fa${i}`} className="cal-arc" d={`M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`} />)}
        {farStrings.map(([a, b], i) => <line key={`fs${i}`} className="cal-string" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
        {farStars.map((d, i) => <circle key={`fd${i}`} className="cal-decoy" cx={d.x} cy={d.y} r={d.r} />)}
        {farNotes.map((n, i) => (
          <text key={`fn${i}`} className="cal-note" x={n.x} y={n.y} transform={`rotate(${n.rot} ${n.x} ${n.y})`}>{n.text}</text>
        ))}
      </g>
      {tethers.map((_, i) => <line key={`t${i}`} ref={(el) => { e.tethers[i] = el; }} className="cal-string" />)}
      {arcs.map((_, i) => <path key={`a${i}`} ref={(el) => { e.arcs[i] = el; }} className="cal-arc" />)}
      {strings.map((_, i) => <line key={`s${i}`} ref={(el) => { e.strings[i] = el; }} className="cal-string" />)}
      {decoys.map((d, i) => <circle key={`d${i}`} ref={(el) => { e.nodes[N_STARS + i] = el; }} className="cal-decoy" r={d.r} />)}
      {notes.map((n, i) => <text key={`n${i}`} ref={(el) => { e.notes[i] = el; }} className="cal-note" x={n.x} y={n.y}>{n.text}</text>)}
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
  const svgRef = useRef<SVGSVGElement>(null);
  const motion = useMemo(() => new SkyMotion(today), [today]);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => { if (focused) rootRef.current?.focus({ preventScroll: true }); }, [focused]);
  useEffect(() => { motion.active = focused; motion.kick(); }, [focused, motion]);
  useEffect(() => { motion.setDay(day); }, [day, motion]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => { motion.reduced = mq.matches; motion.kick(); };
    const onVis = () => { if (!document.hidden) motion.kick(); };
    const svg = svgRef.current;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const q = svgPoint(e);
      if (q) motion.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), q.x, q.y);
    };
    onMq();
    mq.addEventListener('change', onMq);
    document.addEventListener('visibilitychange', onVis);
    svg?.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      mq.removeEventListener('change', onMq);
      document.removeEventListener('visibilitychange', onVis);
      svg?.removeEventListener('wheel', onWheel);
      motion.stop();
    };
  }, [motion]);

  function svgPoint(e: { clientX: number; clientY: number }) {
    const m = svgRef.current?.getScreenCTM();
    return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null;
  }

  function onPointerDown(e: RPointerEvent<SVGSVGElement>) {
    if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, moved: false };
  }
  function onPointerMove(e: RPointerEvent<SVGSVGElement>) {
    const q = svgPoint(e);
    if (q) { motion.pointer = { x: q.x, y: q.y }; motion.cursor = motion.toSky(q.x, q.y); motion.kick(); }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) > 4) {
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.classList.add('panning');
    }
    if (d.moved) {
      const unit = 1 / (svgRef.current?.getScreenCTM()?.a || 1);
      motion.panBy(dx * unit, dy * unit);
      d.x = e.clientX; d.y = e.clientY;
    }
  }
  function onPointerUp(e: RPointerEvent<SVGSVGElement>) {
    if (drag.current?.moved) suppressClick.current = true;
    drag.current = null;
    e.currentTarget.classList.remove('panning');
  }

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

  // Tell the sky what to string up, then draw it where everything is right now.
  useLayoutEffect(() => {
    motion.thread = lit.map((k, w) => starNode(w, k));
    motion.picks = picked.map((k, w) => (k === null ? null : starNode(w, k)));
    motion.over = hover !== null;
    motion.paint();
  });

  const loose = picked.filter((v) => v === null).length;
  const events = eventsOn(day);
  const hoverText = hover ? `${CAL_STAR_NAMES[hover.w]![hover.k]} · ${CAL_WHEELS[hover.w]!.name}` : '';

  return (
    <div className="cal-app" ref={rootRef} tabIndex={0} onKeyDown={onKey}>
      <div className="cal-sky">
        <svg ref={svgRef} viewBox={`0 0 ${SKY_W} ${SKY_H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Calendar sky"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onPointerLeave={() => { motion.cursor = null; motion.pointer = null; motion.kick(); }}
          onClickCapture={(e) => { if (suppressClick.current) { suppressClick.current = false; e.stopPropagation(); } }}
          onDoubleClick={(e) => { if (!(e.target as Element).closest('.cal-star')) motion.resetView(); }}>
          <g ref={(el) => { motion.els.view = el; }}>
            <Backdrop motion={motion} />

            {/* The day's thread. */}
            <path ref={(el) => { motion.els.thread = el; }} className="cal-thread" />

            {/* What the operator has strung together so far. */}
            {picked.map((k, i) => {
              const next = picked[(i + 1) % picked.length];
              return k !== null && next !== null
                ? <line key={`p${i}`} ref={(el) => { motion.els.picks[i] = el; }} className={`cal-pickline${met ? ' met' : ''}`} />
                : null;
            })}

            {CAL_WHEELS.map((w, wi) => (
              <g key={wi} className={`cal-wheel w${wi}`}>
                {CAL_STAR_NAMES[wi]!.map((name, k) => {
                  const isLit = lit[wi] === k;
                  const isPicked = picked[wi] === k;
                  return (
                    <g key={k} ref={(el) => { motion.els.nodes[starNode(wi, k)] = el; }}
                      className={`cal-star${isLit ? ' lit' : ''}${isPicked ? ' picked' : ''}`}
                      onClick={() => pick(wi, k)}
                      onPointerEnter={() => setHover({ w: wi, k })} onPointerLeave={() => setHover(null)}>
                      <circle className="cal-hit" r={14} />
                      {isPicked && <circle className="cal-halo" r={12} />}
                      <Sigil kind={w.sigil} r={isLit ? 7 : 5} />
                      <text className="cal-name" x={9} y={-7}>{name}</text>
                    </g>
                  );
                })}
              </g>
            ))}
          </g>

          {/* The map's own cursor. */}
          <g ref={(el) => { motion.els.cursor = el; }} className={`cal-cursor${hover ? ' over' : ''}`}>
            <g ref={(el) => { motion.els.spin = el; }}>
              <circle className="cal-cursor-ring" r={13} />
              <path className="cal-cursor-ticks" d="M0 -22 V-16 M0 16 V22 M-22 0 H-16 M16 0 H22" />
            </g>
            <circle className="cal-cursor-dot" r={1.8} />
          </g>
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
