import { COMMODITY_IDS } from './balance.js';
import { CLIENT_COMMANDS, COMMANDS, tokenize } from './commands.js';
import { PART_IDS } from './ships.js';

/** Words that can never be variable names: anything in the command reference. */
export const SUBCOMMAND_WORDS = [
  'send', 'list', 'build', 'buy', 'sell', 'all', 'loan', 'repay', 'read', 'found', 'haul', 'remove', 'rm', 'clear',
  'hauler', 'probe', 'dissolve', 'confirm', 'overview', 'fleet', 'sites', 'survey', 'market', 'finance', 'messages',
  'starmap', 'fleet-monitor', 'market-ticker', 'ledger', '*', 'unsave',
];

/** Shapes of entity handles, reserved even before the entity exists. */
const HANDLE_PATTERNS = [/^ship-\d+$/i, /^probe-\d+$/i, /^outpost-\d+$/i, /^station-/i, /^[a-z]+(-[a-z]+)*-\d+[a-z]$/i];

/** Commands whose arguments are saved names or raw values, never expanded. */
const NAME_COMMANDS = ['save', 'delete', 'rename', 'unsave'];

export const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/;

/** Returns an error message, or null if `name` may be used for a new variable. */
export function checkVarName(name: string, entityHandles: string[], existing: string[]): string | null {
  if (!VAR_NAME.test(name)) return 'Names start with a letter or _ and use letters, digits, - or _ (max 32).';
  const lower = name.toLowerCase();
  const words = [...COMMANDS, ...CLIENT_COMMANDS].map((c) => c.name).concat(SUBCOMMAND_WORDS, COMMODITY_IDS, PART_IDS);
  if (words.includes(lower)) return `"${name}" is a command keyword.`;
  if (entityHandles.some((h) => h.toLowerCase() === lower) || HANDLE_PATTERNS.some((p) => p.test(name))) {
    return `"${name}" is (or looks like) a ship, outpost, station or world name.`;
  }
  if (existing.some((v) => v.toLowerCase() === lower)) return `"${name}" is already saved. Use "save -f ${name} ..." to replace it, or "delete ${name}".`;
  return null;
}

/**
 * Replace saved names with their values. Works on whole tokens and on the
 * parts of comma lists ("outpost-1,myroute"). Values can use other names.
 * Lines that manage names (save, delete, rename) are left alone so names and values stay raw.
 */
export function expandVars(line: string, vars: Record<string, string>, depth = 0): string {
  const first = line.trim().split(/\s+/)[0]?.toLowerCase();
  if (depth === 0 && first && NAME_COMMANDS.includes(first)) return line;
  if (depth > 8 || !Object.keys(vars).length) return line;
  let changed = false;
  const out = line
    .split(/(\s+)/)
    .map((tok) => (/^\s+$/.test(tok) ? tok : tok.split(',').map((part) => {
      if (Object.hasOwn(vars, part)) {
        changed = true;
        return vars[part]!;
      }
      return part;
    }).join(',')))
    .join('');
  return changed ? expandVars(out, vars, depth + 1) : out;
}

/** In a saved value, change uses of the name `from` to `to` (whole words and comma-list items only). */
export function renameInValue(value: string, from: string, to: string): string {
  return value
    .split(/(\s+)/)
    .map((tok) => (/^\s+$/.test(tok) ? tok : tok.split(',').map((part) => (part === from ? to : part)).join(',')))
    .join('');
}

/** Commands that only read. Only these can be pinned as pages. */
export function isReadOnly(line: string): boolean {
  const [name, sub] = tokenize(line.trim()).map((t) => t.toLowerCase());
  switch (name) {
    case 'help': case 'ping': case 'status': case 'jobs': case 'history': case 'vars': case 'ship':
      return true;
    case 'survey': case 'outpost': case 'fleet':
      return !sub || sub === 'list';
    case 'market':
      return sub !== 'sell';
    case 'finance': case 'messages':
      return !sub;
    case 'queue':
      return !['haul', 'remove', 'rm', 'clear'].includes(sub ?? '');
    case 'timescale':
      return !sub;
    default:
      return false;
  }
}
