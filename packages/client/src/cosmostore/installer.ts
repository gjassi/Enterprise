/**
 * CosmoStore downloads. Each install is simulated: a download whose speed
 * wobbles around a nominal line rate, sized by the app's (never shown) package
 * size, then a short install step. Downloads live here, not in a window, so
 * they keep going when CosmoStore is closed. Only when one finishes does the
 * app join the user's installed list (and the desktop).
 */
import type { StoreAppId } from '@enterprise/shared';
import { createStore, os, setInstalled } from '../os/store';

/** Package sizes in KB. Made up; they only set how long a download takes. */
const SIZE_KB: Record<StoreAppId, number> = {
  wallet: 5_800,
  comet: 2_300,
  customs: 4_100,
  notes: 1_200,
  static: 1_700,
  nebula: 6_900,
  halting: 2_900,
  calculator: 800,
};

const LINE_KBPS = 950; // nominal download speed
const TICK_MS = 120;
const INSTALL_MS = 1_600;

export type Phase = 'downloading' | 'installing';
export interface Job { phase: Phase; progress: number }
export const downloads = createStore<Partial<Record<StoreAppId, Job>>>({});

const timers = new Map<StoreAppId, ReturnType<typeof setInterval>>();

function setJob(id: StoreAppId, job: Job | null) {
  downloads.set((d) => {
    const next = { ...d };
    if (job) next[id] = job; else delete next[id];
    return next;
  });
}

function stop(id: StoreAppId) {
  clearInterval(timers.get(id));
  timers.delete(id);
}

export function install(id: StoreAppId) {
  if (timers.has(id) || os.get().installed.includes(id)) return;
  const total = SIZE_KB[id];
  let got = 0;
  let speed = LINE_KBPS * 0.4; // ramps up like a real connection
  setJob(id, { phase: 'downloading', progress: 0 });

  timers.set(id, setInterval(() => {
    // Drift toward the line rate with jitter and the odd stall.
    const target = Math.random() < 0.06 ? LINE_KBPS * 0.1 : LINE_KBPS * (0.7 + Math.random() * 0.6);
    speed += (target - speed) * 0.35;
    got = Math.min(total, got + (speed * TICK_MS) / 1000);
    if (got < total) return setJob(id, { phase: 'downloading', progress: got / total });

    // Download done: install with a steady bar, then add it to the desktop.
    stop(id);
    const started = performance.now();
    setJob(id, { phase: 'installing', progress: 0 });
    timers.set(id, setInterval(() => {
      const p = Math.min(1, (performance.now() - started) / INSTALL_MS);
      if (p < 1) return setJob(id, { phase: 'installing', progress: p });
      stop(id);
      setJob(id, null);
      setInstalled(id, true);
    }, TICK_MS));
  }, TICK_MS));
}

/** Cancel a download. Too late once installing has begun. */
export function cancel(id: StoreAppId) {
  if (downloads.get()[id]?.phase !== 'downloading') return;
  stop(id);
  setJob(id, null);
}

export function uninstall(id: StoreAppId) {
  if (timers.has(id)) return;
  setInstalled(id, false);
}

/** On sign-out: drop every download in flight. */
export function cancelAll() {
  for (const id of [...timers.keys()]) stop(id);
  downloads.set({});
}
