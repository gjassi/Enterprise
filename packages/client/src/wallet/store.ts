import type { WalletView } from '@enterprise/shared';
import { createStore } from '../os/store';

/**
 * The signed-in user's CosmoCoin account, shared by every app. Anything that
 * spends or earns CC on the server calls refreshWallet() afterwards so open
 * windows show the new balance.
 */
export interface WalletState {
  view: WalletView | null;
  error: string;
}
export const wallet = createStore<WalletState>({ view: null, error: '' });

async function call(path: string, body?: unknown): Promise<WalletView> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data as WalletView;
}

/** Take a fresh first page, keeping any older pages already loaded below it. */
function merge(prev: WalletView | null, fresh: WalletView): WalletView {
  const oldest = fresh.entries.at(-1)?.id;
  if (!prev?.account || !fresh.account || oldest === undefined || !fresh.more) return fresh;
  // No overlap means entries could be missing in between: start over from the fresh page.
  if (!prev.entries.some((e) => e.id >= oldest)) return fresh;
  const older = prev.entries.filter((e) => e.id < oldest);
  return older.length ? { ...fresh, entries: [...fresh.entries, ...older], more: prev.more } : fresh;
}

function settle(p: Promise<WalletView>): Promise<boolean> {
  return p.then(
    (view) => { wallet.set((s) => ({ view: merge(s.view, view), error: '' })); return true; },
    (e: Error) => { wallet.set((s) => ({ ...s, error: e.message })); return false; },
  );
}

/** Reload the newest entries and the balance. */
export const refreshWallet = () => settle(call('/api/wallet'));
export const openWallet = () => settle(call('/api/wallet/open', {}));
/** Dev tools only. Amount in minor units. */
export const adjustWallet = (amount: number, memo: string) => settle(call('/api/wallet/adjust', { amount, memo }));

/** Append the next page of older entries. */
export async function loadOlder(): Promise<void> {
  const cur = wallet.get().view;
  const last = cur?.entries.at(-1);
  if (!cur || !last || !cur.more) return;
  try {
    const page = await call(`/api/wallet?before=${last.id}`);
    wallet.set((s) => (s.view ? { error: '', view: { ...page, entries: [...s.view.entries, ...page.entries] } } : s));
  } catch (e) {
    wallet.set((s) => ({ ...s, error: (e as Error).message }));
  }
}
