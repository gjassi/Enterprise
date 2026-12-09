/**
 * COS-9 settings from .env (see shared/src/config.ts for the list). In
 * development the .env file is re-read on every request, so editing it takes
 * effect on the next page load or Reboot without restarting the API. Values
 * set in the real environment (tests, production) are used when .env doesn't
 * set them; in production only the real environment is read.
 */
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { parseOsConfig, type OsConfig } from '@enterprise/shared';

const ENV_FILE = new URL('../../../.env', import.meta.url);

function liveEnv(): Record<string, string | undefined> {
  if (process.env.NODE_ENV === 'production') return process.env;
  try {
    return { ...process.env, ...parseEnv(readFileSync(ENV_FILE, 'utf8')) };
  } catch {
    return process.env; // no .env: the environment alone
  }
}

export const osConfig = (): OsConfig => parseOsConfig(liveEnv());
