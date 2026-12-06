import type { CommandResult, GameState } from '@enterprise/shared';

export class Unauthorized extends Error {}

async function req<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (res.status === 401) throw new Unauthorized();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  state: () => req<GameState>('/api/state'),
  command: (line: string) => req<CommandResult>('/api/command', { line }),
  /** For pinned pages: the server refuses anything that changes state. */
  peek: (line: string) => req<CommandResult>('/api/command', { line, readOnly: true }),
  signup: (email: string, password: string) => req<{ ok: true }>('/api/auth/signup', { email, password }),
  login: (email: string, password: string) => req<{ ok: true }>('/api/auth/login', { email, password }),
  logout: () => req<{ ok: true }>('/api/auth/logout', {}),
};
