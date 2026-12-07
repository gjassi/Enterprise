import { useEffect, useState } from 'react';

/** navigator.keyboard is Chromium-only and not in TS's DOM types. */
type KeyboardLock = { lock?: (codes?: string[]) => Promise<void>; unlock?: () => void };
const keyboard = (): KeyboardLock | undefined => (navigator as unknown as { keyboard?: KeyboardLock }).keyboard;

export const isFullscreen = () => !!document.fullscreenElement;

/**
 * Real browser fullscreen. Where the Keyboard Lock API exists, Escape is
 * captured so it can focus the Terminal prompt; holding Esc still exits
 * (the browser guarantees that).
 */
export async function enterFullscreen() {
  if (isFullscreen()) return;
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  try {
    await keyboard()?.lock?.(['Escape']);
  } catch {
    /* unsupported or refused: Esc just exits fullscreen */
  }
}

export async function exitFullscreen() {
  if (isFullscreen()) await document.exitFullscreen();
}

// Release the lock however fullscreen ends (menu, Esc hold, F11...).
document.addEventListener('fullscreenchange', () => {
  if (!isFullscreen()) keyboard()?.unlock?.();
});

export function useIsFullscreen() {
  const [on, setOn] = useState(isFullscreen);
  useEffect(() => {
    const f = () => setOn(isFullscreen());
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  return on;
}

export function useDocumentVisible() {
  const [v, setV] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const f = () => setV(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return v;
}
