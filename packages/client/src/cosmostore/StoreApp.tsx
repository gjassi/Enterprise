import { useState } from 'react';
import { STORE_APPS, type StoreAppId } from '@enterprise/shared';
import { APPS, type AppProps } from '../os/apps';
import { openApp, os, useStore } from '../os/store';
import { cancel, downloads, install, uninstall, type Job } from './installer';
import './store.css';

/** Store listing text. Add an entry when an app joins STORE_APPS. */
const LISTING: Record<StoreAppId, { publisher: string; summary: string; uninstallNote?: string }> = {
  wallet: {
    publisher: 'Cosmos Astro-Logic Corp.',
    summary: 'Your personal CosmoCoin account: balance, account details and a full statement. Separate from any company you run.',
    uninstallNote: 'Your account and balance are kept; reinstall to see them again.',
  },
  customs: {
    publisher: 'Cosmos Astro-Logic Corp.',
    summary: 'Themes and wallpapers for COS-9, paid in CosmoCoin. Needs a CosmoBank account to buy.',
    uninstallNote: 'Everything you bought stays yours and stays applied.',
  },
  notes: {
    publisher: 'Paperweight Software',
    summary: 'Sticky notes for your desktop. Drag them anywhere; they stay where you leave them.',
    uninstallNote: 'Your notes are kept and come back if you reinstall.',
  },
  static: {
    publisher: 'Halfbit Arcade',
    summary: 'Clear a screen of static without touching a dead pixel. Numbers tell you how many are next door.',
  },
  nebula: {
    publisher: 'Starlight Gaming Ltd.',
    summary: 'A small casino played with CosmoCoin: a three-reel slot machine paying up to 100\u00d7 your bet, and blackjack against the dealer. Needs a CosmoBank account.',
    uninstallNote: 'Wins and losses already settled stay in your CosmoBank statement.',
  },
  halting: {
    publisher: 'Department of Decidable Affairs',
    summary: 'Bounties for reasoning about tiny programs: say what they file, how long they run, whether they stop at all, or write the shortest one that works. Comes with a TALLY-6 sandbox. Pays in CosmoCoin.',
    uninstallNote: 'Bounties already paid stay in your CosmoBank statement; drafts stay on this browser.',
  },
  calculator: {
    publisher: 'Paperweight Software',
    summary: 'A calculator with a paper tape. Type straight from the keyboard: brackets, powers, percent and the previous answer.',
    uninstallNote: 'The tape is kept on this browser and comes back if you reinstall.',
  },
  comet: {
    publisher: 'Halfbit Arcade',
    summary: 'Steer a comet through the dark, sweep up stardust and grow your tail. Don’t cross it.',
  },
};

/** CosmoStore: the only place apps are installed and removed. */
export function StoreApp(_: AppProps) {
  const installed = useStore(os, (s) => s.installed);
  const jobs = useStore(downloads, (d) => d);
  return (
    <div className="st-app">
      <header className="st-head">
        <div className="st-brand">COSMOSTORE</div>
        <div className="st-sub">Apps for COS-9</div>
      </header>
      <ul className="st-list">
        {STORE_APPS.map((id) => (
          <Listing key={id} id={id} installed={installed.includes(id)} job={jobs[id]} />
        ))}
      </ul>
    </div>
  );
}

function Listing({ id, installed, job }: { id: StoreAppId; installed: boolean; job?: Job }) {
  const app = APPS[id];
  const info = LISTING[id];
  const [confirming, setConfirming] = useState(false);

  let action;
  if (job) {
    const pct = Math.floor(job.progress * 100);
    action = (
      <div className="st-progress">
        <div className="st-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${app.title} ${job.phase}`}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <span className="st-status">{job.phase === 'downloading' ? `Downloading… ${pct}%` : 'Installing…'}</span>
        {job.phase === 'downloading' && <button className="cos-btn" onClick={() => cancel(id)}>Cancel</button>}
      </div>
    );
  } else if (installed) {
    action = confirming ? (
      <div className="st-actions">
        <button className="cos-btn st-danger" onClick={() => { setConfirming(false); uninstall(id); }}>Confirm uninstall</button>
        <button className="cos-btn" onClick={() => setConfirming(false)}>Keep</button>
      </div>
    ) : (
      <div className="st-actions">
        <button className="cos-btn st-primary" onClick={() => openApp(id)}>Open</button>
        <button className="cos-btn" onClick={() => setConfirming(true)}>Uninstall</button>
      </div>
    );
  } else {
    action = <div className="st-actions"><button className="cos-btn st-primary" onClick={() => install(id)}>Get</button></div>;
  }

  return (
    <li className="st-item">
      <div className="st-icon"><app.Icon /></div>
      <div className="st-info">
        <div className="st-name">{app.title}</div>
        <div className="st-pub">{info.publisher}</div>
        <p>{info.summary}</p>
        {confirming && info.uninstallNote && <p className="st-note">{info.uninstallNote}</p>}
      </div>
      {action}
    </li>
  );
}
