/**
 * Calculator: parse and evaluate an arithmetic expression, and format the result.
 *
 *   + − × ÷   usual precedence, left to right
 *   ^         power, right to left; binds tighter than unary minus (−2^2 = −4)
 *   %         postfix percent: 50% = 0.5
 *   ( )       grouping; missing closing brackets are added at the end
 *   2(3)      a number or bracket next to a bracket multiplies
 *   ans       the previous result
 *
 * Input uses ASCII (* / -); calcPretty turns it into × ÷ − for display.
 */

export class CalcError extends Error {}

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string };

const OPS = '+-*/^%()';

function tokenize(src: string, ans: number): Tok[] {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/(\d)[, ](?=\d)/g, '$1').toLowerCase();
  const out: Tok[] = [];
  for (let i = 0; i < s.length;) {
    const c = s[i]!;
    if (c === ' ') { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    if (s.startsWith('ans', i)) { out.push({ t: 'num', v: ans }); i += 3; continue; }
    if (OPS.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new CalcError(`Unexpected “${src[i]}”`);
  }
  return out;
}

/** Evaluate an expression. Throws CalcError for bad syntax, division by zero or overflow. */
export function calcEvaluate(src: string, ans = 0): number {
  const toks = tokenize(src, ans);
  if (!toks.length) throw new CalcError('Empty');
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => { const k = peek(); return k?.t === 'op' && k.v === v; };
  const startsOperand = () => { const k = peek(); return k !== undefined && (k.t === 'num' || k.v === '('); };

  function expr(): number {
    let v = term();
    while (isOp('+') || isOp('-')) v = (toks[i++] as Tok).v === '+' ? v + term() : v - term();
    return v;
  }
  function term(): number {
    let v = unary();
    for (;;) {
      if (isOp('*')) { i++; v *= unary(); }
      else if (isOp('/')) {
        i++;
        const d = unary();
        if (d === 0) throw new CalcError('Divide by zero');
        v /= d;
      } else if (isOp('(') || (peek()?.t === 'num' && (toks[i - 1] as Tok).v === ')')) v *= unary(); // 2(3), (2)(3), (2)3
      else return v;
    }
  }
  function unary(): number {
    if (isOp('-')) { i++; return -unary(); }
    if (isOp('+')) { i++; return unary(); }
    return power();
  }
  function power(): number {
    const base = postfix();
    if (!isOp('^')) return base;
    i++;
    const v = base ** unary();
    if (Number.isNaN(v)) throw new CalcError('Not a real number');
    return v;
  }
  function postfix(): number {
    let v = primary();
    while (isOp('%')) { i++; v /= 100; }
    return v;
  }
  function primary(): number {
    const k = peek();
    if (!k) throw new CalcError('Incomplete');
    if (k.t === 'num') { i++; return k.v; }
    if (k.v === '(') {
      i++;
      const v = expr();
      if (isOp(')')) i++;
      else if (peek()) throw new CalcError('Syntax error'); // a bracket left open runs to the end
      return v;
    }
    throw new CalcError(startsOperand() ? 'Syntax error' : 'Incomplete');
  }

  const v = expr();
  if (i < toks.length) throw new CalcError('Syntax error');
  if (!Number.isFinite(v)) throw new CalcError('Overflow');
  return v;
}

/** Up to 15 significant digits (enough to hide float noise like 0.1 + 0.2), thousands separated; scientific notation when very large or small. */
export function calcFormat(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-9) {
    const [m, e] = n.toExponential(9).split('e');
    return `${m!.replace(/\.?0+$/, '')}e${e!.replace('+', '')}`;
  }
  const fixed = Number(n.toPrecision(15)).toString();
  const [int, frac] = fixed.split('.');
  const sign = int!.startsWith('-') ? '−' : '';
  const grouped = int!.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (frac ? `.${frac}` : '');
}

/** Display form of typed input: × ÷ − and Ans. */
export const calcPretty = (src: string) =>
  src.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/ans/g, 'Ans');

/** Flip the sign of the last number in the expression (the ± key). */
export function calcNegateLast(src: string): string {
  const m = /(ans|\d+\.?\d*|\.\d+)$/.exec(src);
  if (!m) return src.endsWith('-') ? src.slice(0, -1) : src + '-';
  const at = m.index;
  const before = src.slice(0, at);
  // A minus right before the number is a sign (not subtraction) at the start or after an operator or bracket.
  if (before.endsWith('-') && (before.length === 1 || '+-*/^('.includes(before[before.length - 2]!))) {
    return before.slice(0, -1) + m[0];
  }
  return `${before}-${m[0]}`;
}

// ── Keypad and keyboard input ──────────────────────────────────────────────

export interface CalcTapeEntry { expr: string; value: number }
export interface CalcState {
  /** What's typed, in ASCII (* / -). */
  expr: string;
  /** Just evaluated: the display shows tape[0], and typing a number starts afresh. */
  fresh: boolean;
  error: string;
  /** Newest first. */
  tape: CalcTapeEntry[];
  /** Position while stepping back through the tape (−1: not recalling). */
  recall: number;
}
export const CALC_TAPE_MAX = 60;
export const calcInitial = (tape: CalcTapeEntry[] = []): CalcState => ({ expr: '', fresh: false, error: '', tape, recall: -1 });

export type CalcAction =
  | { type: 'key'; id: string } // '0'-'9' '.' '+' '-' '*' '/' '^' '%' '(' ')' 'ans' 'neg' 'back' 'clear' '='
  | { type: 'recall'; dir: 1 | -1 }
  | { type: 'paste'; text: string }
  | { type: 'pick'; index: number }
  | { type: 'clearTape' };

const BINARY = '+*/^';
const edit = (s: CalcState, expr: string): CalcState => ({ ...s, expr, fresh: false, error: '', recall: -1 });

/** Every way input changes the calculator. Pure, so keys typed faster than a render still apply in order. */
export function calcReduce(s: CalcState, a: CalcAction): CalcState {
  const ans = s.tape[0]?.value ?? 0;
  switch (a.type) {
    case 'clearTape': return { ...s, tape: [], fresh: false, recall: -1 };
    case 'recall': {
      if (!s.tape.length) return s;
      const recall = Math.max(-1, Math.min(s.tape.length - 1, s.recall + a.dir));
      return { ...s, recall, fresh: false, error: '', expr: recall < 0 ? '' : s.tape[recall]!.expr };
    }
    case 'paste': {
      const clean = a.text.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/[^0-9.+\-*/^%()]/g, '');
      return clean ? edit(s, (s.fresh ? '' : s.expr) + clean) : s;
    }
    case 'pick': {
      const e = s.tape[a.index];
      if (!e) return s;
      const v = e.value < 0 ? `(${e.value})` : String(e.value);
      return edit(s, s.fresh || !s.expr ? v : s.expr + v);
    }
  }

  const id = a.id;
  switch (id) {
    case 'clear': return { ...s, expr: '', fresh: false, error: '', recall: -1 };
    case 'back': return edit(s, s.fresh ? '' : s.expr.endsWith('ans') ? s.expr.slice(0, -3) : s.expr.slice(0, -1));
    case 'neg': return edit(s, calcNegateLast(s.fresh ? 'ans' : s.expr));
    case '=': {
      if (!s.expr || s.fresh) return s;
      try {
        const value = calcEvaluate(s.expr, ans);
        return { ...s, fresh: true, error: '', recall: -1, tape: [{ expr: s.expr, value }, ...s.tape].slice(0, CALC_TAPE_MAX) };
      } catch (e) {
        return { ...s, error: e instanceof CalcError ? e.message : 'Error' };
      }
    }
  }
  // After a result, an operator carries it on ("× 2" means Ans × 2) and anything else starts afresh.
  const start = s.fresh ? (BINARY.includes(id) || id === '-' || id === '%' ? 'ans' : '') : s.expr;
  if (BINARY.includes(id)) {
    if (start === '') return edit(s, `ans${id}`);
    if (BINARY.includes(start.at(-1)!)) return edit(s, start.slice(0, -1) + id); // a second operator replaces the first
    if (/[-+*/^]-$/.test(start)) return edit(s, start.slice(0, -2) + id);
    return edit(s, start + id);
  }
  if (id === '-' && /--$/.test(start)) return s;
  if (id === '.') {
    const last = /(\d*\.?\d*)$/.exec(start)![0];
    if (last.includes('.')) return s;
    return edit(s, start + (last === '' ? '0.' : '.'));
  }
  if (/^[0-9()%]$/.test(id) || id === '-' || id === 'ans') return edit(s, start + id);
  return s;
}

/** The live result shown while typing, or '' when there's nothing worth showing. */
export function calcPreview(s: CalcState): string {
  if (s.fresh || !/[-+*/^%(]|ans/.test(s.expr.replace(/^-/, ''))) return '';
  try { return calcFormat(calcEvaluate(s.expr, s.tape[0]?.value ?? 0)); } catch { return ''; }
}
