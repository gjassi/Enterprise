/** Command specs shared by the server (help, dispatch) and client (completion). */

export interface CommandSpec { name: string; usage: string; summary: string }

export const COMMANDS: CommandSpec[] = [
  { name: 'help', usage: 'help [command]', summary: 'List commands or show usage.' },
  { name: 'ping', usage: 'ping', summary: 'No-op. Confirms the command layer is listening.' },
  { name: 'status', usage: 'status', summary: 'Company summary.' },
  { name: 'company', usage: 'company found [name] | company dissolve [confirm]', summary: 'Found a new company, or close yours for good to start over.' },
  { name: 'survey', usage: 'survey send <probe> <world> | survey list', summary: 'Send a probe to scan a world, or list scan reports.' },
  { name: 'claim', usage: 'claim <world>/deposit-<n>', summary: 'Licence a surveyed deposit.' },
  { name: 'outpost', usage: 'outpost build <world>/deposit-<n> | outpost list', summary: 'Build a mining outpost on a claimed deposit.' },
  { name: 'haul', usage: '[n] haul <ship> <outpost>[,<outpost>...] <station>', summary: 'Fly a hauler through one or more outposts, loading ore, then deliver to a station. If the ship is busy, offers to queue the trip (y/n). A leading n runs the trip n times.' },
  { name: 'queue', usage: 'queue [ship] | [n] queue haul <ship> <outpost>[,...] <station> | queue remove <ship> <n> | queue clear <ship>', summary: 'Queue trips for a hauler (FIFO; starts at once if free), view queues, or remove trips. "3 queue haul ..." queues the trip 3 times.' },
  { name: 'fleet', usage: 'fleet [list] | fleet buy <hauler|probe>', summary: 'Show ships or buy one.' },
  { name: 'ship', usage: 'ship <ship>', summary: 'A ship\'s parts, their condition and effects, and what each service would cost.' },
  { name: 'repair', usage: 'repair <ship> <part|all>', summary: 'Cheap, partial fix while docked. Each repair lowers that part\'s max a little.' },
  { name: 'restore', usage: 'restore <ship> <part|all>', summary: 'Full overhaul back to the part\'s current max while docked. Costs more, takes longer.' },
  { name: 'replace', usage: 'replace <ship> <part>', summary: 'Fit a new part (100%, max 100%) while docked. Most expensive.' },
  { name: 'market', usage: 'market [station] | market sell <commodity> <qty|all> [station]', summary: 'Show prices or sell cargo held at a station.' },
  { name: 'finance', usage: 'finance | finance loan <amount> | finance repay <amount>', summary: 'Ledger summary, borrow or repay.' },
  { name: 'jobs', usage: 'jobs', summary: 'Running jobs and their ETAs.' },
  { name: 'messages', usage: 'messages [read]', summary: 'Show inbox, or mark all read.' },
  { name: 'history', usage: 'history', summary: 'Your past companies.' },
  { name: 'save', usage: 'save [-f] <name> <text...>', summary: 'Save a line or fragment under a name. Typing the name anywhere uses the saved text. Saving over a name asks first; -f replaces without asking.' },
  { name: 'delete', usage: 'delete <name>', summary: 'Delete a saved name.' },
  { name: 'rename', usage: 'rename <old> <new>', summary: 'Rename a saved name. Other saved names that use it are updated too.' },
  { name: 'vars', usage: 'vars', summary: 'List your saved names and their values.' },
  { name: 'timescale', usage: 'timescale [multiplier]', summary: 'Show the game speed, or change it (dev builds only).' },
];

/** Most times one line can repeat a trip, as in "5 queue haul ...". */
export const MAX_REPEAT = 20;

/** Commands handled entirely in the browser. */
export const CLIENT_COMMANDS: CommandSpec[] = [
  { name: 'clear', usage: 'clear', summary: 'Clear the console.' },
  { name: 'run', usage: 'run <starmap|fleet-monitor|market-ticker|ledger>', summary: 'Launch a portal application.' },
  { name: 'open', usage: 'open <overview|fleet|sites|survey|market|finance|messages|page>', summary: 'Switch panel or pinned page.' },
  { name: 'pin', usage: 'pin <read-only command>', summary: 'Pin a command\'s output as a live page in the menu, e.g. "pin help", "pin queue ship-1".' },
  { name: 'unpin', usage: 'unpin <page> | unpin *', summary: 'Remove a pinned page, or all of them.' },
  { name: 'exit', usage: 'exit | exit confirm', summary: 'Preview, then close the Enterprise Terminal window (you stay logged in).' },
];

export function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]!);
  return out;
}
