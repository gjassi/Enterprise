/** What a dev-tools shutdown also stops on this machine, besides closing COS-9. */
export interface DevShutdownOptions {
  /** The dev servers (API, worker, web) started by `npm run dev`. */
  servers: boolean;
  /** The database and Navigator containers (`docker compose down`; data volumes are kept). */
  containers: boolean;
  /** Docker Desktop itself. Implies containers. */
  docker: boolean;
}
export const DEV_SHUTDOWN_DEFAULTS: DevShutdownOptions = { servers: true, containers: true, docker: false };

export interface DevShutdownResult {
  /** What will be stopped, in order, as short phrases for the powered-off screen. */
  steps: string[];
  /** Whether the API and web servers are among them (so "Power on" can't work until `npm run dev`). */
  serversStopping: boolean;
}

export function parseDevShutdown(v: unknown): DevShutdownOptions {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const docker = o.docker === true;
  return { servers: o.servers === true, containers: docker || o.containers === true, docker };
}
