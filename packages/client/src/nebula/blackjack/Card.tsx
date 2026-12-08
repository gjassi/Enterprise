import type { ReactElement, Ref } from 'react';
import { bjRank, bjSuit, type BjCard, type BjSuit } from '@enterprise/shared';

/** Four sci-fi suits: nova and core print warm, orbit and void cool. */
const SUIT_PATHS: Record<BjSuit, ReactElement> = {
  nova: <path d="M12 1.5 L14.6 9.4 L22.5 12 L14.6 14.6 L12 22.5 L9.4 14.6 L1.5 12 L9.4 9.4 Z" fill="currentColor" />,
  core: (
    <>
      <path d="M12 2.5 L21.5 12 L12 21.5 L2.5 12 Z" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="12" cy="12" r="3.8" fill="currentColor" />
    </>
  ),
  orbit: (
    <>
      <circle cx="12" cy="12" r="5.6" fill="currentColor" />
      <ellipse cx="12" cy="12" rx="10.8" ry="3.6" fill="none" stroke="currentColor" strokeWidth="1.9" transform="rotate(-24 12 12)" />
    </>
  ),
  void: (
    <>
      <path d="M12 2 L20.7 7 L20.7 17 L12 22 L3.3 17 L3.3 7 Z" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    </>
  ),
};

export const SuitIcon = ({ suit, className = 'bj-suit' }: { suit: BjSuit; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">{SUIT_PATHS[suit]}</svg>
);

/** One card; null is face down. */
export function CardFace({ card, className = '', ref }: { card: BjCard | null; className?: string; ref?: Ref<HTMLDivElement> }) {
  if (card === null) {
    return (
      <div ref={ref} className={`bj-card back ${className}`} aria-label="Face-down card">
        <div className="bj-back-mark">LN</div>
      </div>
    );
  }
  const rank = bjRank(card), suit = bjSuit(card);
  return (
    <div ref={ref} className={`bj-card s-${suit} ${className}`} aria-label={`${rank} of ${suit}`}>
      <div className="bj-corner"><span>{rank}</span><SuitIcon suit={suit} /></div>
      <SuitIcon suit={suit} className="bj-pip" />
      <div className="bj-corner br"><span>{rank}</span><SuitIcon suit={suit} /></div>
    </div>
  );
}
