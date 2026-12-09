import { createContext, useContext } from 'react';

export interface Session {
  email: string;
  /** DEV_TOOLS is on: apps may show developer-only controls. */
  devTools: boolean;
  logout: () => Promise<void>;
  /** Save, then replay the boot sequence and re-enter the desktop. */
  reboot: () => Promise<void>;
  /** Save, power the screen off and try to close the window. With dev tools, also stops what's ticked in Settings › System. */
  shutdown: () => Promise<void>;
}
export const SessionContext = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside a signed-in desktop');
  return s;
}
