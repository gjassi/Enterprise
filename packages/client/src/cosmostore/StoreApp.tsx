import { useState } from 'react';
import { STORE_APPS, type StoreAppId } from '@enterprise/shared';
import { APPS } from '../os/apps';
import type { AppProps } from '../os/appDef';
import { openApp, os, osConfig, useStore } from '../os/store';
import { cancel, downloads, install, uninstall, type Job } from './installer';
import './store.css';

/** CosmoStore: the only place apps are installed and removed. */
export function StoreApp(_: AppProps) {
  const installed = useStore(os, (s) => s.installed);
  const jobs = useStore(downloads, (d) => d);
  const off = useStore(osConfig, (c) => c.appsOff);
  return (
    <div className="st-app">
      <header className="st-head">
        <div className="st-brand">COSMOSTORE</div>
        <div className="st-sub">Apps for COS-9</div>
      </header>
      <ul className="st-list">
        {STORE_APPS.filter((id) => !off.includes(id)).map((id) => (
          <Listing key={id} id={id} installed={installed.includes(id)} job={jobs[id]} />
        ))}
      </ul>
    </div>
  );
}

function Listing({ id, installed, job }: { id: StoreAppId; installed: boolean; job?: Job }) {
  const app = APPS[id];
  const info = app.store;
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
