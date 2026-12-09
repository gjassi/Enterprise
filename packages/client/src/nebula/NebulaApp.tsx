import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { formatCC, type BjView, type NebulaInfo } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { SlotsGame } from './SlotsGame';
import { BlackjackGame } from './blackjack/BlackjackGame';
import { SymbolIcon } from './symbols';
import { CardFace } from './blackjack/Card';
import { call } from './api';
import './casino.css';

/*
 * Lucky Nebula casino: a menu with one panel per game. A blackjack hand in
 * play takes you straight back to it. Add a game by adding it to GAMES.
 */

export interface GameProps { active: boolean; focused: boolean; onBack: () => void }

interface GameDef {
  id: string;
  name: string;
  blurb: string;
  /** Class for the panel's own colours. */
  theme: string;
  Art: ComponentType;
  Game: ComponentType<GameProps>;
}

const SlotsArt = () => (
  <div className="lnc-art-slots">{(['nebula', 'rocket', 'comet'] as const).map((s) => <SymbolIcon key={s} s={s} />)}</div>
);
const BlackjackArt = () => (
  <div className="lnc-art-bj">
    <CardFace card={0} />
    <CardFace card={2 * 13 + 12} />
  </div>
);

const GAMES: GameDef[] = [
  { id: 'slots', name: 'Slots', blurb: 'Three reels, one line. Three of a kind pays up to 100×.', theme: 'lnc-slots', Art: SlotsArt, Game: SlotsGame },
  { id: 'blackjack', name: 'Blackjack', blurb: 'Beat the dealer to 21. Blackjack pays 3 to 2.', theme: 'lnc-bj', Art: BlackjackArt, Game: BlackjackGame },
];

export function NebulaApp({ active, focused }: AppProps) {
  /** undefined while checking for a hand in play. */
  const [game, setGame] = useState<string | null | undefined>(undefined);
  const [balance, setBalance] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    call<BjView>('/api/nebula/blackjack').then(
      (v) => setGame((g) => (g === undefined ? (v.round?.phase === 'player' ? 'blackjack' : null) : g)),
      () => setGame((g) => (g === undefined ? null : g)),
    );
  }, []);

  const loadBalance = useCallback(() => call<NebulaInfo>('/api/nebula').then((i) => setBalance(i.balance), () => {}), []);
  useEffect(() => { if (active && game === null) loadBalance(); }, [active, game, loadBalance]);

  if (game === undefined) return <div className="lnc-menu" />;
  const current = GAMES.find((g) => g.id === game);
  if (current) return <current.Game active={active} focused={focused} onBack={() => setGame(null)} />;

  return (
    <div className="lnc-menu">
      <div className="ln-title">LUCKY <span>NEBULA</span></div>
      <div className="lnc-balance">
        <span>Balance</span>
        <strong>{balance === undefined ? '…' : balance === null ? 'No CosmoBank account' : formatCC(balance)}</strong>
      </div>
      <div className="lnc-games">
        {GAMES.map((g) => (
          <button key={g.id} className={`lnc-panel ${g.theme}`} onClick={() => setGame(g.id)}>
            <g.Art />
            <span className="lnc-name">{g.name}</span>
            <span className="lnc-blurb">{g.blurb}</span>
          </button>
        ))}
      </div>
      {balance === null && <p className="lnc-note">The games play with CosmoCoin: install CosmoBank from CosmoStore and open an account.</p>}
    </div>
  );
}
