/**
 * TALLY-6: the Bureau's counter machine. Six instructions, four registers
 * (A–D) holding whole numbers from 0 up. Programs are text, one instruction
 * per line, with optional `label:` prefixes and `;` comments.
 *
 *   INC r     r = r + 1
 *   DEC r     r = r − 1 (0 stays 0)
 *   JZ r L    jump to L if r is 0
 *   JMP L     jump to L
 *   OUT r     file r on the output tape
 *   HLT       halt (running off the end halts too)
 *
 * A step is one executed instruction (HLT included). Length, for golf, is
 * the number of instructions; labels and comments are free. Both the client
 * sandbox and the server's verifier run programs through this module only.
 */

export const TALLY_REGS = ['A', 'B', 'C', 'D'] as const;
export const TALLY_OPS = ['INC', 'DEC', 'JZ', 'JMP', 'OUT', 'HLT'] as const;
export type TallyOp = (typeof TALLY_OPS)[number];

export const TALLY_MAX_SOURCE = 8_000; // characters
export const TALLY_MAX_LENGTH = 256; // instructions
export const TALLY_MAX_TAPE = 1_000; // output values
/** Largest value a register may be given as input. */
export const TALLY_MAX_INPUT = 1e12;

export interface TallyInstr {
  op: TallyOp;
  /** Register index for INC, DEC, JZ, OUT. */
  reg: number;
  /** Instruction index to jump to for JZ, JMP (may equal length: halt). */
  target: number;
  /** 1-based source line, for highlighting. */
  line: number;
}
export interface TallyProgram { code: TallyInstr[] }
export interface TallyError { line: number; message: string }

const LABEL = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Parse source into a program, or report every error found. */
export function parseTally(src: string): { program: TallyProgram | null; errors: TallyError[] } {
  const errors: TallyError[] = [];
  if (src.length > TALLY_MAX_SOURCE) return { program: null, errors: [{ line: 1, message: `Program is over ${TALLY_MAX_SOURCE} characters.` }] };

  const labels = new Map<string, number>();
  const pending: { op: TallyOp; args: string[]; line: number }[] = [];
  src.split('\n').forEach((raw, i) => {
    const line = i + 1;
    let text = raw.replace(/[;#].*$/, '').trim();
    // Any number of labels may precede an instruction, on its line or alone.
    for (let m; (m = /^([^\s:]+)\s*:\s*/.exec(text)); text = text.slice(m[0].length)) {
      const name = m[1]!.toLowerCase();
      if (!LABEL.test(name)) errors.push({ line, message: `“${m[1]}” isn’t a valid label.` });
      else if (labels.has(name)) errors.push({ line, message: `Label “${m[1]}” is defined twice.` });
      else labels.set(name, pending.length);
    }
    if (!text) return;
    const [word, ...args] = text.split(/[\s,]+/);
    const op = word!.toUpperCase() as TallyOp;
    if (!TALLY_OPS.includes(op)) return errors.push({ line, message: `Unknown instruction “${word}”.` });
    pending.push({ op, args, line });
  });

  const code: TallyInstr[] = [];
  for (const { op, args, line } of pending) {
    const want = op === 'HLT' ? 0 : op === 'JZ' ? 2 : 1;
    if (args.length !== want) {
      errors.push({ line, message: `${op} takes ${want === 0 ? 'nothing' : want === 1 ? 'one operand' : 'a register and a label'}.` });
      continue;
    }
    let reg = -1, target = -1;
    if (op !== 'HLT' && op !== 'JMP') {
      reg = (TALLY_REGS as readonly string[]).indexOf(args[0]!.toUpperCase());
      if (reg < 0) { errors.push({ line, message: `“${args[0]}” isn’t a register (A, B, C or D).` }); continue; }
    }
    if (op === 'JZ' || op === 'JMP') {
      const name = args[want - 1]!.toLowerCase();
      const t = labels.get(name);
      if (t === undefined) { errors.push({ line, message: `No label called “${args[want - 1]}”.` }); continue; }
      target = t;
    }
    code.push({ op, reg, target, line });
  }
  if (code.length > TALLY_MAX_LENGTH) errors.push({ line: 1, message: `Programs are limited to ${TALLY_MAX_LENGTH} instructions.` });
  return errors.length ? { program: null, errors } : { program: { code }, errors };
}

export interface TallyState {
  pc: number;
  regs: number[];
  out: number[];
  steps: number;
  /** running, or why it stopped. */
  status: 'running' | 'halted' | 'tape-full';
}

/** A fresh machine: inputs fill A, B, … and the rest start at 0. */
export function tallyStart(inputs: readonly number[] = []): TallyState {
  const regs = TALLY_REGS.map((_, i) => {
    const v = inputs[i] ?? 0;
    return Number.isSafeInteger(v) && v > 0 ? Math.min(v, TALLY_MAX_INPUT) : 0;
  });
  return { pc: 0, regs, out: [], steps: 0, status: 'running' };
}

/** Execute one instruction in place. Does nothing once stopped. */
export function tallyStep(p: TallyProgram, s: TallyState): void {
  if (s.status !== 'running') return;
  const ins = p.code[s.pc];
  if (!ins) { s.status = 'halted'; return; }
  s.steps++;
  switch (ins.op) {
    case 'INC': s.regs[ins.reg]!++; s.pc++; break;
    case 'DEC': if (s.regs[ins.reg]! > 0) s.regs[ins.reg]!--; s.pc++; break;
    case 'JZ': s.pc = s.regs[ins.reg] === 0 ? ins.target : s.pc + 1; break;
    case 'JMP': s.pc = ins.target; break;
    case 'OUT':
      if (s.out.length >= TALLY_MAX_TAPE) { s.status = 'tape-full'; return; }
      s.out.push(s.regs[ins.reg]!); s.pc++; break;
    case 'HLT': s.status = 'halted'; return;
  }
  if (s.pc >= p.code.length) s.status = 'halted';
}

/** Run until it stops or maxSteps steps have run (then status stays 'running'). */
export function tallyRun(p: TallyProgram, inputs: readonly number[], maxSteps: number, s = tallyStart(inputs)): TallyState {
  if (p.code.length === 0) s.status = 'halted';
  const stopAt = s.steps + maxSteps;
  while (s.status === 'running' && s.steps < stopAt) tallyStep(p, s);
  return s;
}
