import { useEffect, useState } from 'react';
import { CC_OPENING_DEPOSIT, WALLET_KINDS, formatCC, parseCC, type WalletEntry } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { useStore } from '../os/store';
import { useSession } from '../os/session';
import { adjustWallet, loadOlder, openWallet, refreshWallet, wallet } from './store';
import './wallet.css';

const POLL_MS = 15_000;
const when = (t: number) =>
  new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** CosmoBank: the user's personal CosmoCoin account and statement. */
export function WalletApp({ active }: AppProps) {
  const session = useSession();
  const view = useStore(wallet, (w) => w.view);
  const error = useStore(wallet, (w) => w.error);
  const [busy, setBusy] = useState(false);

  // Refresh while the window is in use; other apps call refreshWallet() after spending.
  useEffect(() => {
    if (!active) return;
    refreshWallet();
    const t = setInterval(refreshWallet, POLL_MS);
    return () => clearInterval(t);
  }, [active]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  if (!view) {
    return <div className="cc-app cc-center">{error ? <p className="cc-error">{error}</p> : <p className="cc-dim">Connecting…</p>}</div>;
  }

  if (!view.account) {
    return (
      <div className="cc-app cc-center">
        <div className="cc-welcome">
          <div className="cc-brand">COSMOBANK</div>
          <h2>Open a personal account</h2>
          <p>A CosmoCoin (CC) account held in your own name. It is separate from any company you run: company credits can’t be paid in, and CC can’t be spent on company costs.</p>
          <p>Opening deposit: <strong>{formatCC(CC_OPENING_DEPOSIT)}</strong></p>
          <button className="cos-btn cc-primary" disabled={busy} onClick={() => run(openWallet)}>Open account</button>
          {error && <p className="cc-error">{error}</p>}
        </div>
      </div>
    );
  }

  const { account, entries, more } = view;
  return (
    <div className="cc-app">
      <header className="cc-head">
        <div>
          <div className="cc-brand">COSMOBANK · PERSONAL ACCOUNT</div>
          <dl className="cc-meta">
            <dt>Account no.</dt><dd>{account.number}</dd>
            <dt>Holder</dt><dd>{session.email}</dd>
            <dt>Opened</dt><dd>{when(account.openedAt)}</dd>
          </dl>
        </div>
        <div className="cc-balance">
          <span>Available balance</span>
          <strong>{formatCC(account.balance)}</strong>
        </div>
      </header>

      {error && <p className="cc-error cc-pad">{error}</p>}
      {session.devTools && <DevAdjust busy={busy} run={run} />}

      <div className="cc-statement">
        <table>
          <thead>
            <tr><th>Date</th><th>Description</th><th className="num">Amount</th><th className="num">Balance</th></tr>
          </thead>
          <tbody>{entries.map((e) => <Row key={e.id} e={e} />)}</tbody>
        </table>
        {more && <button className="cos-btn cc-more" disabled={busy} onClick={() => run(loadOlder)}>Show older entries</button>}
      </div>
    </div>
  );
}

function Row({ e }: { e: WalletEntry }) {
  const label = WALLET_KINDS[e.kind] ?? e.kind;
  return (
    <tr>
      <td className="cc-date">{when(e.at)}</td>
      <td>{label}{e.memo && <span className="cc-memo"> — {e.memo}</span>}</td>
      <td className={`num ${e.amount < 0 ? 'debit' : 'credit'}`}>{formatCC(e.amount, { signed: true })}</td>
      <td className="num">{formatCC(e.balanceAfter)}</td>
    </tr>
  );
}

function DevAdjust({ busy, run }: { busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const units = parseCC(amount);
  return (
    <form className="cc-dev cc-pad" onSubmit={(ev) => {
      ev.preventDefault();
      if (!units) return;
      run(async () => { if (await adjustWallet(units, memo || 'Dev adjustment')) { setAmount(''); setMemo(''); } });
    }}>
      <span className="cc-dim">DEV</span>
      <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="± CC, e.g. 25 or -3.50" aria-label="Amount in CC" />
      <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Memo" aria-label="Memo" maxLength={120} />
      <button className="cos-btn" disabled={busy || !units}>Adjust</button>
    </form>
  );
}
