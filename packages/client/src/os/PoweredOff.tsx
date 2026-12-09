import { useEffect } from 'react';

export interface PowerOff {
  /** What the dev shutdown is stopping (empty outside dev tools, or when nothing was ticked). */
  steps: string[];
  serversStopping: boolean;
  /** What was asked to stop, for the restart hint. */
  containers: boolean;
  docker: boolean;
  error: string;
}

/** How to get back up, given what was stopped. */
export function restartHint(o: PowerOff): string {
  const cmds = [o.containers && 'npm run db:up', o.serversStopping && 'npm run dev'].filter(Boolean).join(' && ');
  const then = o.serversStopping ? '' : ', then POWER ON';
  return `${o.docker ? 'Open Docker Desktop, then ' : ''}${cmds}${then}`;
}

/** After Shut down: a dark screen. COS-9 tries to close its window; browsers only allow that for windows a script opened. */
export function PoweredOff({ off, onPowerOn }: { off: PowerOff; onPowerOn: () => void }) {
  useEffect(() => {
    const t = setTimeout(() => window.close(), 400);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="cos-off" onContextMenu={(e) => e.preventDefault()}>
      <div className="cos-off-inner">
        <p className="cos-off-title">COS-9 HALTED</p>
        <p>Session saved. It is now safe to close this window.</p>
        {off.steps.length > 0 && (
          <div className="cos-off-dev">
            <p className="dim">DEV · stopping on this machine:</p>
            <ul>{off.steps.map((s) => <li key={s}>{s}</li>)}</ul>
            <p className="dim">To start again: <code>{restartHint(off)}</code></p>
          </div>
        )}
        {off.error && <p className="cos-off-error">{off.error}</p>}
        {!off.serversStopping && <button className="cos-off-btn" onClick={onPowerOn} autoFocus>POWER ON</button>}
      </div>
    </div>
  );
}
