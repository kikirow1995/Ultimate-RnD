/**
 * Safe arithmetic for calculator blocks (no eval / Function). Grammar: see FORMULA_HELP
 * in src/doc/spec.ts.
 *
 *   formula    := comparison
 *   comparison := sum (( < | <= | > | >= | == | != ) sum)?      → 1 or 0, never chained
 *   sum        := product (( + | - ) product)*
 *   product    := unary (( * | / | % ) unary)*                  (% is the remainder)
 *   unary      := ( + | - ) unary | power                        so -2^2 = -4
 *   power      := primary ( ^ unary )?                          right-associative
 *   primary    := number | id | fn "(" args ")" | "(" formula ")"
 *
 * Formulas are parsed once into an AST (Pratt parser), names are checked against the ids
 * the calculator knows, and the AST is turned into closures for fast re-evaluation while a
 * slider moves. Lenient aliases help with model-written formulas: ** for ^, = and <> for
 * == and !=, and the Unicode operators − × ÷ ≤ ≥ ≠.
 */

export class FormulaError extends Error {
  /** 0-based offset of the problem in the formula, when known. */
  readonly position?: number;

  constructor(message: string, position?: number) {
    super(message);
    this.name = 'FormulaError';
    this.position = position;
  }
}

/** A compiled formula: call it with values for its ids. `refs` lists the ids it reads. */
export interface CompiledFormula {
  (vars: Record<string, number>): number;
  readonly refs: readonly string[];
}

/* ───────────────────────── Tokens ───────────────────────── */

type TokenType = 'number' | 'name' | 'op' | '(' | ')' | ',' | 'end';

interface Token {
  type: TokenType;
  /** Normalised text (aliases mapped to the canonical operator). */
  text: string;
  pos: number;
}

const NUMBER_RE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const NAME_RE = /[A-Za-z_][A-Za-z0-9_]*/y;

/** Multi-character operators first, then single characters (incl. Unicode aliases). */
const OPERATORS: [string, string][] = [
  ['**', '^'],
  ['<=', '<='],
  ['>=', '>='],
  ['==', '=='],
  ['!=', '!='],
  ['<>', '!='],
  ['+', '+'],
  ['-', '-'],
  ['−', '-'],
  ['–', '-'],
  ['*', '*'],
  ['×', '*'],
  ['/', '/'],
  ['÷', '/'],
  ['%', '%'],
  ['^', '^'],
  ['<', '<'],
  ['>', '>'],
  ['=', '=='],
  ['≤', '<='],
  ['≥', '>='],
  ['≠', '!='],
];

const at = (pos: number) => `at position ${pos + 1}`;

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  outer: while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    NUMBER_RE.lastIndex = i;
    const num = NUMBER_RE.exec(src);
    if (num) {
      tokens.push({ type: 'number', text: num[0], pos: i });
      i += num[0].length;
      continue;
    }
    NAME_RE.lastIndex = i;
    const name = NAME_RE.exec(src);
    if (name) {
      tokens.push({ type: 'name', text: name[0], pos: i });
      i += name[0].length;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ',') {
      tokens.push({ type: ch, text: ch, pos: i });
      i++;
      continue;
    }
    for (const [op, canonical] of OPERATORS) {
      if (src.startsWith(op, i)) {
        tokens.push({ type: 'op', text: canonical, pos: i });
        i += op.length;
        continue outer;
      }
    }
    throw new FormulaError(`Unexpected character "${ch}" ${at(i)}`, i);
  }
  tokens.push({ type: 'end', text: '', pos: src.length });
  return tokens;
}

/* ───────────────────────── AST ───────────────────────── */

type BinaryOp = '+' | '-' | '*' | '/' | '%' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!=';
type FnName = 'min' | 'max' | 'round' | 'floor' | 'ceil' | 'abs' | 'sqrt' | 'pow' | 'log10' | 'ln' | 'exp' | 'if';

type Node =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'neg'; arg: Node }
  | { kind: 'binary'; op: BinaryOp; left: Node; right: Node }
  | { kind: 'call'; fn: FnName; args: Node[] };

/** [left, right] binding powers (Pratt). Left-associative ops bind tighter on the right. */
const INFIX: Record<BinaryOp, [number, number]> = {
  '<': [1, 2],
  '<=': [1, 2],
  '>': [1, 2],
  '>=': [1, 2],
  '==': [1, 2],
  '!=': [1, 2],
  '+': [3, 4],
  '-': [3, 4],
  '*': [5, 6],
  '/': [5, 6],
  '%': [5, 6],
  '^': [9, 8],
};
/** Prefix +/- bind looser than ^ (so -2^2 = -4) and tighter than * and /. */
const PREFIX_BP = 7;
const COMPARISONS = new Set<string>(['<', '<=', '>', '>=', '==', '!=']);

const ARITY: Record<FnName, [number, number]> = {
  min: [1, Infinity],
  max: [1, Infinity],
  round: [1, 2],
  floor: [1, 1],
  ceil: [1, 1],
  abs: [1, 1],
  sqrt: [1, 1],
  pow: [2, 2],
  log10: [1, 1],
  ln: [1, 1],
  exp: [1, 1],
  if: [3, 3],
};
const FUNCTION_NAMES = Object.keys(ARITY) as FnName[];

const describeToken = (t: Token) => (t.type === 'end' ? 'the end of the formula' : `"${t.text}"`);

/** Closest known name (edit distance ≤ 2, or a case-only difference). */
function suggest(name: string, known: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestDist = 3;
  for (const k of known) {
    if (k.toLowerCase() === name.toLowerCase()) return k;
    const d = editDistance(name.toLowerCase(), k.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = k;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

class Parser {
  private i = 0;
  readonly refs: string[] = [];

  constructor(
    private readonly tokens: Token[],
    private readonly known: ReadonlySet<string>,
  ) {}

  parse(): Node {
    if (this.peek().type === 'end') throw new FormulaError('The formula is empty', 0);
    const node = this.expr(0);
    const t = this.peek();
    if (t.type === ')') throw new FormulaError(`Unexpected ")" ${at(t.pos)}: there is no "(" to close`, t.pos);
    if (t.type === ',') throw new FormulaError(`Unexpected "," ${at(t.pos)}: commas only separate function arguments`, t.pos);
    return node;
  }

  private peek(): Token {
    return this.tokens[this.i];
  }

  private next(): Token {
    return this.tokens[this.i++];
  }

  private expr(minBp: number): Node {
    let left = this.prefix();
    let compared = false;
    for (;;) {
      const t = this.peek();
      if (t.type === 'number' || t.type === 'name' || t.type === '(') {
        throw new FormulaError(`Missing an operator before ${describeToken(t)} ${at(t.pos)}`, t.pos);
      }
      if (t.type !== 'op') break;
      const op = t.text as BinaryOp;
      const [lbp, rbp] = INFIX[op];
      if (lbp < minBp) break;
      if (COMPARISONS.has(op)) {
        if (compared) throw new FormulaError(`Comparisons can't be chained ${at(t.pos)}: use if(…) to combine conditions`, t.pos);
        compared = true;
      }
      this.next();
      left = { kind: 'binary', op, left, right: this.operand(t, rbp) };
    }
    return left;
  }

  /** The right-hand side of an operator, with a clear message when it is missing. */
  private operand(op: Token, bp: number): Node {
    const t = this.peek();
    if (t.type === 'end' || t.type === ')' || t.type === ',' || (t.type === 'op' && t.text !== '-' && t.text !== '+')) {
      const hint = op.text === '%' ? ' (% is the remainder operator; write x / 100 for a percentage)' : '';
      throw new FormulaError(`Expected a value after "${op.text}" ${at(op.pos)} but found ${describeToken(t)}${hint}`, t.pos);
    }
    return this.expr(bp);
  }

  private prefix(): Node {
    const t = this.next();
    switch (t.type) {
      case 'number':
        return { kind: 'num', value: Number(t.text) };
      case 'name':
        return this.peek().type === '(' ? this.call(t) : this.variable(t);
      case '(': {
        const inner = this.expr(0);
        const close = this.next();
        if (close.type !== ')') throw new FormulaError(`Missing ")" to close the "(" ${at(t.pos)}`, close.pos);
        return inner;
      }
      case 'op':
        if (t.text === '-' || t.text === '+') {
          const arg = this.operand(t, PREFIX_BP);
          return t.text === '-' ? { kind: 'neg', arg } : arg;
        }
        throw new FormulaError(`Expected a number, name or "(" ${at(t.pos)} but found "${t.text}"`, t.pos);
      default:
        throw new FormulaError(`Expected a number, name or "(" ${at(t.pos)} but found ${describeToken(t)}`, t.pos);
    }
  }

  private variable(t: Token): Node {
    const name = t.text;
    if (!this.known.has(name)) {
      if ((FUNCTION_NAMES as string[]).includes(name.toLowerCase()))
        throw new FormulaError(`"${name}" is a function ${at(t.pos)}: write ${name.toLowerCase()}(…)`, t.pos);
      const hint = suggest(name, [...this.known]);
      throw new FormulaError(`Unknown name "${name}" ${at(t.pos)}${hint ? `. Did you mean "${hint}"?` : ''}`, t.pos);
    }
    if (!this.refs.includes(name)) this.refs.push(name);
    return { kind: 'var', name };
  }

  private call(t: Token): Node {
    const fn = t.text.toLowerCase() as FnName;
    if (!(fn in ARITY)) {
      const hint = suggest(fn, FUNCTION_NAMES);
      throw new FormulaError(
        `Unknown function "${t.text}" ${at(t.pos)}${hint ? `. Did you mean "${hint}"?` : `. Available: ${FUNCTION_NAMES.join(', ')}`}`,
        t.pos,
      );
    }
    const open = this.next();
    const args: Node[] = [];
    if (this.peek().type !== ')') {
      for (;;) {
        args.push(this.expr(0));
        if (this.peek().type !== ',') break;
        this.next();
      }
    }
    const close = this.next();
    if (close.type !== ')') throw new FormulaError(`Missing ")" to close ${fn}( ${at(open.pos)}`, close.pos);
    const [min, max] = ARITY[fn];
    if (args.length < min || args.length > max) {
      const want = min === max ? `${min}` : max === Infinity ? `at least ${min}` : `${min} or ${max}`;
      throw new FormulaError(
        `${fn}() takes ${want} argument${want === '1' ? '' : 's'} but got ${args.length} ${at(t.pos)}`,
        t.pos,
      );
    }
    return { kind: 'call', fn, args };
  }
}

/* ───────────────────────── Evaluation ───────────────────────── */

type Evaluator = (vars: Record<string, number>) => number;

/** Round half away from zero to `digits` places (negative digits round to tens, hundreds…). */
export function roundTo(x: number, digits = 0): number {
  if (!Number.isFinite(x) || !Number.isFinite(digits)) return Number.isFinite(digits) ? x : NaN;
  const d = Math.max(-15, Math.min(15, Math.trunc(digits)));
  // Shift via the decimal exponent so 1.005 rounds to 1.01 (no binary drift).
  const shift = (v: number, by: number) => {
    const [m, e] = v.toExponential().split('e');
    return Number(`${m}e${Number(e) + by}`);
  };
  const rounded = Math.round(shift(Math.abs(x), d));
  return Math.sign(x) * shift(rounded, -d) || 0;
}

const UNARY_FNS: Partial<Record<FnName, (x: number) => number>> = {
  floor: Math.floor,
  ceil: Math.ceil,
  abs: Math.abs,
  sqrt: Math.sqrt,
  log10: Math.log10,
  ln: Math.log,
  exp: Math.exp,
};

const BINARY_FNS: Record<BinaryOp, (a: number, b: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '^': (a, b) => a ** b,
  '<': (a, b) => (a < b ? 1 : 0),
  '<=': (a, b) => (a <= b ? 1 : 0),
  '>': (a, b) => (a > b ? 1 : 0),
  '>=': (a, b) => (a >= b ? 1 : 0),
  '==': (a, b) => (a === b ? 1 : 0),
  '!=': (a, b) => (a !== b ? 1 : 0),
};

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function build(node: Node): Evaluator {
  switch (node.kind) {
    case 'num': {
      const v = node.value;
      return () => v;
    }
    case 'var': {
      const name = node.name;
      return (vars) => {
        const v = hasOwn(vars, name) ? vars[name] : undefined;
        if (typeof v !== 'number') throw new FormulaError(`No value for "${name}"`);
        return v;
      };
    }
    case 'neg': {
      const arg = build(node.arg);
      return (vars) => -arg(vars);
    }
    case 'binary': {
      const left = build(node.left);
      const right = build(node.right);
      const op = BINARY_FNS[node.op];
      return (vars) => op(left(vars), right(vars));
    }
    case 'call':
      return buildCall(node.fn, node.args.map(build));
  }
}

function buildCall(fn: FnName, args: Evaluator[]): Evaluator {
  switch (fn) {
    case 'if': {
      const [cond, then, otherwise] = args;
      // Lazy: only the chosen branch runs, so if(x == 0, 0, 1 / x) is safe.
      return (vars) => {
        const c = cond(vars);
        if (Number.isNaN(c)) return NaN;
        return c !== 0 ? then(vars) : otherwise(vars);
      };
    }
    case 'min':
      return (vars) => Math.min(...args.map((a) => a(vars)));
    case 'max':
      return (vars) => Math.max(...args.map((a) => a(vars)));
    case 'round': {
      const [x, digits] = args;
      return (vars) => roundTo(x(vars), digits ? digits(vars) : 0);
    }
    case 'pow': {
      const [a, b] = args;
      return (vars) => a(vars) ** b(vars);
    }
    default: {
      const f = UNARY_FNS[fn]!;
      const [x] = args;
      return (vars) => f(x(vars));
    }
  }
}

/* ───────────────────────── Public API ───────────────────────── */

/** Compile once, evaluate many times. Throws FormulaError on syntax errors / unknown names. */
export function compileFormula(source: string, knownIds: string[]): CompiledFormula {
  const parser = new Parser(tokenize(source), new Set(knownIds));
  const evaluate = build(parser.parse());
  return Object.assign((vars: Record<string, number>) => evaluate(vars), { refs: parser.refs as readonly string[] });
}

export function evaluateFormula(source: string, vars: Record<string, number>): number {
  return compileFormula(source, Object.keys(vars))(vars);
}
