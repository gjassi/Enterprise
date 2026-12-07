import { useState, type FormEvent } from 'react';
import { api } from './api';
import { VERSION } from './Portal';

const BANNER = String.raw`
 _____ _   _ _____ _____ ____  ____  ____  ___ ____  _____
| ____| \ | |_   _| ____|  _ \|  _ \|  _ \|_ _/ ___|| ____|
|  _| |  \| | | | |  _| | |_) | |_) | |_) || |\___ \|  _|
| |___| |\  | | | | |___|  _ <|  __/|  _ < | | ___) | |___
|_____|_| \_| |_| |_____|_| \_\_|   |_| \_\___|____/|_____|`;

export function Login({ onAuthed }: { onAuthed: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await (mode === 'login' ? api.login(email, password) : api.signup(email, password));
      onAuthed();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ent login-screen">
    <div className="login">
      <pre className="banner">{BANNER}</pre>
      <p className="dim">INTERSTELLAR RESOURCE CONSORTIUM · TERMINAL ACCESS {VERSION}</p>
      <form onSubmit={submit} className="box login-box">
        <span className="box-title">{mode === 'login' ? 'OPERATOR LOGIN' : 'NEW OPERATOR REGISTRATION'}</span>
        <label>
          EMAIL&gt; <input autoFocus value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" />
        </label>
        <label>
          PASSWORD&gt; <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </label>
        {error && <p className="err">!! {error}</p>}
        <div className="row">
          <button className="btn" disabled={busy} type="submit">[ {mode === 'login' ? 'LOG IN' : 'REGISTER'} ]</button>
          <button className="btn link" type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>
            {mode === 'login' ? 'no account? register' : 'have an account? log in'}
          </button>
        </div>
      </form>
    </div>
    </div>
  );
}
