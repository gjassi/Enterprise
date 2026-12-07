import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { PARTS, band, type PartId, type ShipView } from '@enterprise/shared';

/**
 * Blueprint of a ship, side on, nose to the right. Each part is its own shape:
 * its fill rises with condition, a dashed line marks its max, and its colour
 * follows the condition band. The hull is the frame; its plates drop out as it
 * wears. Colours come from --sd-* variables set by whoever hosts the diagram.
 *
 * To draw a new part, add a PartShape below for the classes that carry it.
 */

interface PartShape {
  /** Outline(s) of the part; also the area its condition fills. */
  outline: ReactNode;
  /** Fill gauge box, in viewBox units: [left, top, right, bottom]. Keeps the part's bounds tight. */
  gauge: [number, number, number, number];
  /** Extra line work that belongs to the part but isn't filled. */
  detail?: ReactNode;
  /** Label position and the point its leader line touches. */
  label: { x: number; y: number; to: [number, number]; anchor?: 'start' | 'middle' | 'end' };
}

/** Mule-class hauler. ViewBox 720 x 260. */
const HAULER: Partial<Record<PartId, PartShape>> = {
  engines: {
    outline: <>
      <path d="M92 80 L40 66 L28 70 L28 124 L40 128 L92 114 Z" />
      <path d="M92 146 L40 132 L28 136 L28 190 L40 194 L92 180 Z" />
      <rect x="92" y="76" width="40" height="108" rx="6" />
    </>,
    gauge: [28, 66, 132, 194],
    detail: <path d="M44 80v34M56 82v30M44 146v34M56 148v30M100 92h24M100 168h24" />,
    label: { x: 70, y: 30, to: [70, 66], anchor: 'middle' },
  },
  reactor: {
    outline: <rect x="142" y="88" width="88" height="84" rx="38" />,
    gauge: [142, 88, 230, 172],
    detail: <><circle cx="186" cy="130" r="22" /><circle cx="186" cy="130" r="9" /><path d="M164 130h-14M208 130h14" /></>,
    label: { x: 186, y: 238, to: [186, 172], anchor: 'middle' },
  },
  hold: {
    outline: <rect x="242" y="72" width="278" height="116" rx="4" />,
    gauge: [242, 72, 520, 188],
    detail: <path d="M335 72v116M428 72v116M250 130h262M288 80v8M381 80v8M474 80v8M288 172v8M381 172v8M474 172v8" />,
    label: { x: 381, y: 30, to: [381, 72], anchor: 'middle' },
  },
  nav: {
    outline: <path d="M532 94 L626 94 C660 100 684 114 694 130 C684 146 660 160 626 166 L532 166 Z" />,
    gauge: [532, 94, 694, 166],
    detail: <><path d="M600 94V54M588 54a12 6 0 0 0 24 0" /><circle cx="600" cy="48" r="3" /><path d="M640 112l22 10M640 148l22-10M556 112h40M556 148h40" /></>,
    label: { x: 712, y: 30, to: [606, 50], anchor: 'end' },
  },
};

/** Hull: frame rails and the plates riveted to them. */
const RAILS = 'M84 60 H646 M84 200 H646 M84 60 V200 M646 60 L700 130 L646 200';
const PLATES = 10;
const PLATE_W = 52;
const plateX = (i: number) => 92 + i * (PLATE_W + 2);
const HULL_LABEL = { x: 520, y: 238, to: [520, 204] as [number, number] };

export function ShipDiagram({ ship, selected, onSelect, title }: {
  ship: ShipView;
  selected: PartId | null;
  onSelect: (id: PartId | null) => void;
  /** Short overlay word, e.g. IN TRANSIT or IN THE YARD. */
  title?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const parts = new Map(ship.parts.map((p) => [p.id, p]));
  if (ship.class !== 'hauler' || !parts.size) return <p className="sd-none">No blueprint for this class yet.</p>;

  const props = (id: PartId) => {
    const p = parts.get(id)!;
    const b = band(p.c);
    return {
      className: `sd-part sd-${b} ${selected === id ? 'sd-sel' : ''}`,
      role: 'button',
      tabIndex: 0,
      'aria-label': `${PARTS[id].name} ${p.c}% of max ${p.max}%`,
      'aria-pressed': selected === id,
      onClick: () => onSelect(selected === id ? null : id),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(selected === id ? null : id); }
      },
    };
  };

  const label = (id: PartId, l: PartShape['label']) => {
    const p = parts.get(id)!;
    const anchor = l.anchor ?? 'middle';
    const above = l.y < l.to[1];
    return (
      <g className="sd-label">
        <path className="sd-leader" d={`M${l.to[0]} ${l.to[1]} L${l.x} ${above ? l.y + 8 : l.y - 18}`} />
        <text x={l.x} y={l.y} textAnchor={anchor}>
          <tspan className="sd-name">{PARTS[id].name.toUpperCase()}</tspan>
          <tspan className="sd-pct" dx="8">{Math.round(p.c)}%</tspan>
        </text>
      </g>
    );
  };

  const hull = parts.get('hull');
  const lit = hull ? Math.ceil((hull.c / 100) * PLATES) : 0;
  const maxPlates = hull ? Math.ceil((hull.max / 100) * PLATES) : 0;

  return (
    <svg className="sd" viewBox="0 0 720 260" role="group" aria-label={`${ship.handle} blueprint`}>
      <defs>
        <pattern id={`grid-${uid}`} width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" className="sd-grid" />
        </pattern>
      </defs>
      <rect width="720" height="260" fill={`url(#grid-${uid})`} />

      {/* Struts joining the modules: structure, not a part. */}
      <path className="sd-strut" d="M132 118h10M132 142h10M230 118h12M230 142h12M520 118h12M520 142h12" />

      {hull && (
        <g {...props('hull')}>
          <path className="sd-hit" d={RAILS} />
          <path className="sd-outline sd-rail" d={RAILS} />
          {Array.from({ length: PLATES }, (_, i) => (
            <g key={i} className={i < lit ? 'sd-plate on' : i < maxPlates ? 'sd-plate' : 'sd-plate gone'}>
              <rect x={plateX(i)} y="52" width={PLATE_W} height="8" />
              <rect x={plateX(i)} y="200" width={PLATE_W} height="8" />
            </g>
          ))}
        </g>
      )}

      {(Object.entries(HAULER) as [PartId, PartShape][]).filter(([id]) => parts.has(id)).map(([id, s]) => {
        const p = parts.get(id)!;
        const [left, top, right, bottom] = s.gauge;
        const h = bottom - top;
        const level = bottom - (h * p.c) / 100;
        const maxLevel = bottom - (h * p.max) / 100;
        return (
          <g key={id} {...props(id)}>
            <clipPath id={`clip-${uid}-${id}`}>{s.outline}</clipPath>
            <g clipPath={`url(#clip-${uid}-${id})`}>
              <rect className="sd-fill" x={left} y={level} width={right - left} height={bottom - level} />
              {p.max < 100 && <path className="sd-max" d={`M${left} ${maxLevel}H${right}`} />}
            </g>
            <g className="sd-outline">{s.outline}</g>
            {s.detail && <g className="sd-detail">{s.detail}</g>}
          </g>
        );
      })}

      {(Object.entries(HAULER) as [PartId, PartShape][]).filter(([id]) => parts.has(id)).map(([id, s]) => <g key={id}>{label(id, s.label)}</g>)}
      {hull && label('hull', HULL_LABEL)}

      {title && <text className="sd-title" x="12" y="250">{title}</text>}
    </svg>
  );
}
