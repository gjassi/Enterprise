import { useCallback, useEffect } from 'react';
import type { AppProps } from '../os/appDef';
import { countRender, onAppClose, promptFocus } from '../os/store';
import { useSession } from '../os/session';
import { Portal } from './Portal';

// Closing the window resets the session's window content: the console clears
// (the component unmounts) and pinned pages are removed. Saved names live on the server.
onAppClose('enterprise', () => localStorage.removeItem('enterprise.pins'));

/** The Enterprise Terminal, hosted in a COS-9 window. */
export function EnterpriseApp({ active, focused, close }: AppProps) {
  countRender('enterprise');
  const { logout } = useSession();
  const registerFocus = useCallback((fn: (() => void) | null) => { promptFocus.current = fn; }, []);
  useEffect(() => () => { promptFocus.current = null; }, []);
  return (
    <div className="ent">
      <Portal active={active} focused={focused} onLogout={logout} onExit={close} registerFocus={registerFocus} />
    </div>
  );
}
