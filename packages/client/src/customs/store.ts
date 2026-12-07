import type { CustomsView } from '@enterprise/shared';
import { createStore } from '../os/store';
import { refreshWallet } from '../wallet/store';

/** Customs prices and what the user owns. Settings reads it too, to lock paid themes and wallpapers. */
export interface CustomsState { view: CustomsView | null; error: string }
export const customs = createStore<CustomsState>({ view: null, error: '' });

async function call(path: string, body?: unknown): Promise<CustomsView> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await r.json().catch(() => ({}));
  // A 409 means the price moved: take the fresh prices, then report it.
  if (r.status === 409 && data.view) customs.set({ view: data.view, error: data.error });
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  return data as CustomsView;
}

export function refreshCustoms(): Promise<void> {
  return call('/api/customs').then((view) => customs.set({ view, error: '' }), (e: Error) => customs.set((s) => ({ ...s, error: e.message })));
}

/** Buy at the price the user was shown. Returns true when it went through. */
export async function buy(itemId: string, price: number): Promise<boolean> {
  try {
    const view = await call('/api/customs/buy', { itemId, price });
    customs.set({ view, error: '' });
    refreshWallet();
    return true;
  } catch (e) {
    customs.set((s) => ({ ...s, error: (e as Error).message }));
    return false;
  }
}

export const resetCustoms = () => customs.set({ view: null, error: '' });
