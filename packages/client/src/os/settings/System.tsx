import { useState } from 'react';
import { useSession } from '../session';
import { minimizeApp } from '../store';

/** Whether Settings tucks itself away before a reboot. On unless turned off; remembered on this browser. */
const MINIMIZE_KEY = 'cos9.rebootMinimizesSettings';

export function System() {
  const session = useSession();
  const [minimize, setMinimize] = useState(() => localStorage.getItem(MINIMIZE_KEY) !== '0');

  const toggle = (on: boolean) => {
    setMinimize(on);
    localStorage.setItem(MINIMIZE_KEY, on ? '1' : '0');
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
      <p className="cos-note">Your desktop and open windows are saved.</p>
    </>
  );
}
