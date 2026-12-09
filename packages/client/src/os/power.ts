import { DEV_SHUTDOWN_DEFAULTS, parseDevShutdown, type DevShutdownOptions } from '@enterprise/shared';

/** What a dev shutdown also stops. Remembered on this browser. */
const KEY = 'cos9.devShutdown';

export function loadShutdownPrefs(): DevShutdownOptions {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseDevShutdown(JSON.parse(raw)) : { ...DEV_SHUTDOWN_DEFAULTS };
  } catch {
    return { ...DEV_SHUTDOWN_DEFAULTS };
  }
}
export const saveShutdownPrefs = (o: DevShutdownOptions) => localStorage.setItem(KEY, JSON.stringify(o));
