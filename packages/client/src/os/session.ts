import { createContext, useContext } from 'react';

export interface Session {
  email: string;
  logout: () => Promise<void>;
}
export const SessionContext = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside a signed-in desktop');
  return s;
}
