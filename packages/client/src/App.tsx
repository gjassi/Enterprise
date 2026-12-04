import { useEffect, useState } from 'react';
import { api, Unauthorized } from './api';
import { Login } from './Login';
import { Portal } from './Portal';

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    api.state().then(() => setAuthed(true)).catch((e) => setAuthed(e instanceof Unauthorized ? false : true));
  }, []);
  if (authed === null) return <div className="boot">BOOTING ENTERPRISE PORTAL<span className="cursor" /></div>;
  return authed ? <Portal onLogout={() => setAuthed(false)} /> : <Login onAuthed={() => setAuthed(true)} />;
}
