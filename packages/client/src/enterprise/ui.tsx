import type { ReactNode } from 'react';

export function Box({ title, children, className = '', actions }: { title: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`box ${className}`}>
      <span className="box-title">{title}</span>
      {actions && <span className="box-actions">{actions}</span>}
      {children}
    </section>
  );
}

export function Btn({ onClick, children, disabled, title, kind }: { onClick: () => void; children: ReactNode; disabled?: boolean; title?: string; kind?: 'warn' | 'danger' }) {
  return (
    <button className={`btn ${kind ?? ''}`} onClick={onClick} disabled={disabled} title={title}>
      [{children}]
    </button>
  );
}

export const cr = (n: number) => `${n < 0 ? '-' : ''}CR ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

/** Real ms -> game duration string. */
export function gameDur(realMs: number, scale: number) {
  const mins = Math.max(0, Math.round((realMs * scale) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
}

export function realDur(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export function bar(fraction: number, width = 20) {
  const f = Math.max(0, Math.min(1, fraction));
  const filled = Math.round(f * width);
  return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}]`;
}

/** Game clock: elapsed game time since founding. */
export function gameClock(now: number, foundedAt: number, scale: number) {
  const mins = Math.floor(((now - foundedAt) * scale) / 60_000);
  const day = Math.floor(mins / 1440) + 1;
  const hh = String(Math.floor((mins % 1440) / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `DAY ${day} ${hh}:${mm}`;
}
