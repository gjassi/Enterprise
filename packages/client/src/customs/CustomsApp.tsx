import { useEffect, useState } from 'react';
import { CUSTOMS_ITEMS, formatCC, type CustomsItem } from '@enterprise/shared';
import type { AppProps } from '../os/appDef';
import { os, useStore } from '../os/store';
import { wallet, refreshWallet } from '../wallet/store';
import { buy, customs, refreshCustoms } from './store';
import './customs.css';

/** Customs: buy themes and wallpapers with CosmoCoin. Owned items can be applied from here or Settings. */
export function CustomsApp({ active }: AppProps) {
  const { view, error } = useStore(customs, (s) => s);
  const balance = useStore(wallet, (w) => w.view?.account?.balance ?? null);
  const theme = useStore(os, (s) => s.theme);
  const wallpaper = useStore(os, (s) => s.wallpaper);

  useEffect(() => { if (active) { refreshCustoms(); refreshWallet(); } }, [active]);

  return (
    <div className="cu-app">
      <header className="cu-head">
        <div>
          <div className="cu-brand">CUSTOMS</div>
          <div className="cu-sub">Themes and wallpapers for COS-9. Paid in CosmoCoin; yours for good.</div>
        </div>
        <div className="cu-bal">{balance === null ? 'No CosmoBank account' : formatCC(balance)}</div>
      </header>
      {error && <p className="cu-error" role="alert">{error}</p>}
      {!view ? <p className="cu-dim cu-pad">Loading…</p> : (
        <ul className="cu-grid">
          {CUSTOMS_ITEMS.map((item) => {
            const price = view.items.find((i) => i.id === item.id)?.price ?? item.listPrice;
            const applied = item.kind === 'theme' ? theme === item.ref : wallpaper === item.ref;
            return <Item key={item.id} item={item} price={price} owned={view.owned.includes(item.id)} applied={applied} />;
          })}
        </ul>
      )}
    </div>
  );
}

function Item({ item, price, owned, applied }: { item: CustomsItem; price: number; owned: boolean; applied: boolean }) {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const apply = () => os.set((s) => (item.kind === 'theme' ? { ...s, theme: item.ref } : { ...s, wallpaper: item.ref }));

  let action;
  if (owned) {
    action = applied ? <span className="cu-dim">In use</span> : <button className="cos-btn" onClick={apply}>Apply</button>;
  } else if (step === 'confirm' || step === 'busy') {
    action = (
      <div className="cu-confirm">
        <button className="cos-btn cu-primary" disabled={step === 'busy'} onClick={async () => {
          setStep('busy');
          const ok = await buy(item.id, price);
          setStep('idle');
          if (ok) apply();
        }}>Pay {formatCC(price)}</button>
        <button className="cos-btn" disabled={step === 'busy'} onClick={() => setStep('idle')}>Cancel</button>
      </div>
    );
  } else {
    action = <button className="cos-btn cu-primary" onClick={() => setStep('confirm')}>Buy · {formatCC(price)}</button>;
  }

  return (
    <li className="cu-item">
      <div className="cu-preview">
        {item.kind === 'wallpaper'
          ? <span className={`wp wp-${item.ref}`} />
          : <span className="cu-swatch" data-theme={item.ref}>{SWATCH.map((v) => <span key={v} style={{ background: `var(${v})` }} />)}</span>}
      </div>
      <div className="cu-name">{item.name} <span className="cu-kind">{item.kind}</span></div>
      <p className="cu-blurb">{item.blurb}</p>
      <div className="cu-action">{owned && <span className="cu-owned">Owned</span>}{action}</div>
    </li>
  );
}

const SWATCH = ['--win-frame', '--win-title-bg', '--term-bg', '--term-fg', '--bar-bg'];
