import { useState } from 'react';
import { useSession } from '../session';
import type { DevShutdownOptions } from '@enterprise/shared';
import { minimizeApp } from '../store';
import { loadShutdownPrefs, saveShutdownPrefs } from '../power';

/** Whether Settings tucks itself away before a reboot. On unless turned off; remembered on this browser. */
const MINIMIZE_KEY = 'cos9.rebootMinimizesSettings';

export function System() {
  const session = useSession();
  const [minimize, setMinimize] = useState(() => localStorage.getItem(MINIMIZE_KEY) !== '0');

  const toggle = (on: boolean) => {
    setMinimize(on);
    localStorage.setItem(MINIMIZE_KEY, on ? '1' : '0');
  };
  const [dev, setDev] = useState(loadShutdownPrefs);
  const setOpt = (k: keyof DevShutdownOptions, on: boolean) => {
    const next = { ...dev, [k]: on };
    if (k === 'docker' && on) next.containers = true; // quitting Docker takes the containers with it
    if (k === 'containers' && !on) next.docker = false;
    setDev(next);
    saveShutdownPrefs(next);
  };
  const reboot = () => {
    if (minimize) minimizeApp('settings');
    void session.reboot();
  };

  return (
    <>
      <h2>SYSTEM</h2>

      <h3>Power</h3>
      <div className="cos-row">
        <button className="cos-btn" onClick={reboot}>Reboot</button>
        <label className="cos-check">
          <input type="checkbox" checked={minimize} onChange={(e) => toggle(e.target.checked)} />
          Minimize Settings on reboot
        </label>
      </div>
      <div className="cos-row">
        <button className="cos-btn" onClick={() => void session.shutdown()}>Shut down</button>
      </div>
      <p className="cos-note">Your desktop and open windows are saved. Shut down also sits under the COS-9 label on the bar.</p>

      {session.devTools && (
        <>
          <h3>Shut down (dev tools)</h3>
          <p className="cos-note">Also stop these on this machine when shutting down:</p>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.45rem' }}>
          <label className="cos-check">
            <input type="checkbox" checked={dev.servers} onChange={(e) => setOpt('servers', e.target.checked)} />
            Dev servers (API, worker and web from <code>npm run dev</code>)
          </label>
          <label className="cos-check">
            <input type="checkbox" checked={dev.containers} onChange={(e) => setOpt('containers', e.target.checked)} />
            Database and Navigator containers (<code>docker compose down</code>; data is kept)
          </label>
          <label className="cos-check">
            <input type="checkbox" checked={dev.docker} onChange={(e) => setOpt('docker', e.target.checked)} />
            Quit Docker Desktop (stops every container, not just this project's)
          </label>
          </div>
        </>
      )}
    </>
  );
}
