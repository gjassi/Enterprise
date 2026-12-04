/** Command specs shared by the server (help, dispatch) and client (completion). */

export interface CommandSpec { name: string; usage: string; summary: string }

export const COMMANDS: CommandSpec[] = [
  { name: 'help', usage: 'help [command]', summary: 'List commands or show usage.' },
  { name: 'ping', usage: 'ping', summary: 'No-op. Confirms the command layer is listening.' },
  { name: 'status', usage: 'status', summary: 'Company summary.' },
  { name: 'company', usage: 'company found [name]', summary: 'Found a new company (when you have none).' },
  { name: 'survey', usage: 'survey send <probe> <world> | survey list', summary: 'Send a probe to scan a world, or list scan reports.' },
  { name: 'claim', usage: 'claim <world>/deposit-<n>', summary: 'Licence a surveyed deposit.' },
  { name: 'outpost', usage: 'outpost build <world>/deposit-<n> | outpost list', summary: 'Build a mining outpost on a claimed deposit.' },
  { name: 'haul', usage: 'haul <ship> <outpost>[,<outpost>...] <station>', summary: 'Fly a free hauler through one or more outposts, loading ore, then deliver to a station.' },
  { name: 'queue', usage: 'queue [ship] | queue haul <ship> <outpost>[,...] <station> | queue remove <ship> <n> | queue clear <ship>', summary: 'Queue trips for a hauler (FIFO; starts at once if free), view queues, or remove trips.' },
  { name: 'fleet', usage: 'fleet [list] | fleet buy <hauler|probe>', summary: 'Show ships or buy one.' },
  { name: 'market', usage: 'market [station] | market sell <commodity> <qty|all> [station]', summary: 'Show prices or sell cargo held at a station.' },
  { name: 'finance', usage: 'finance | finance loan <amount> | finance repay <amount>', summary: 'Ledger summary, borrow or repay.' },
  { name: 'jobs', usage: 'jobs', summary: 'Running jobs and their ETAs.' },
  { name: 'messages', usage: 'messages [read]', summary: 'Show inbox, or mark all read.' },
  { name: 'history', usage: 'history', summary: 'Your past companies.' },
];

/** Commands handled entirely in the browser. */
export const CLIENT_COMMANDS: CommandSpec[] = [
  { name: 'clear', usage: 'clear', summary: 'Clear the console.' },
  { name: 'run', usage: 'run <starmap|fleet-monitor|market-ticker|ledger>', summary: 'Launch a portal application.' },
  { name: 'open', usage: 'open <overview|fleet|sites|survey|market|finance|messages>', summary: 'Switch panel.' },
];

export function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]!);
  return out;
}
