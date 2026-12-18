import { describe, expect, it } from 'vitest';
import { compileFormula, evaluateFormula, FormulaError, roundTo } from '@/doc/formula';

const ev = (src: string, vars: Record<string, number> = {}) => evaluateFormula(src, vars);

/** Compile against `known` and return the FormulaError it throws. */
function errorOf(src: string, known: string[] = []): FormulaError {
  try {
    compileFormula(src, known);
  } catch (e) {
    expect(e).toBeInstanceOf(FormulaError);
    return e as FormulaError;
  }
  throw new Error(`expected "${src}" to fail`);
}

describe('formula: numbers', () => {
  it.each([
    ['42', 42],
    ['3.5', 3.5],
    ['.5', 0.5],
    ['5.', 5],
    ['1e3', 1000],
    ['2.5E-2', 0.025],
    ['1e+2', 100],
    ['  7  ', 7],
  ])('%s = %d', (src, want) => {
    expect(ev(src)).toBe(want);
  });
});

describe('formula: precedence and associativity', () => {
  it.each([
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['10 - 4 - 3', 3],
    ['100 / 10 / 5', 2],
    ['2 * 3 / 4', 1.5],
    ['2 ^ 3 ^ 2', 512],
    ['(2 ^ 3) ^ 2', 64],
    ['2 ^ 3 * 2', 16],
    ['2 * 3 ^ 2', 18],
    ['7 % 3', 1],
    ['2 + 7 % 3 * 2', 4],
    ['10 - 2 * 3 + 1', 5],
    ['((1 + 2))', 3],
  ])('%s = %d', (src, want) => {
    expect(ev(src)).toBe(want);
  });
});

describe('formula: unary operators', () => {
  it.each([
    ['-3', -3],
    ['+3', 3],
    ['--3', 3],
    ['-2 ^ 2', -4],
    ['(-2) ^ 2', 4],
    ['2 ^ -1', 0.5],
    ['2 ^ -1 * 4', 2],
    ['-2 ^ -2', -0.25],
    ['2 * -3', -6],
    ['-3 * -3', 9],
    ['4 - -2', 6],
    ['-(2 + 3)', -5],
    ['-x ^ 2', -9],
  ])('%s = %d', (src, want) => {
    expect(ev(src, { x: 3 })).toBe(want);
  });
});

describe('formula: comparisons', () => {
  it.each([
    ['3 > 2', 1],
    ['3 < 2', 0],
    ['2 <= 2', 1],
    ['2 >= 3', 0],
    ['2 == 2', 1],
    ['2 != 2', 0],
    ['1 + 1 == 2', 1],
    ['2 * 3 > 5 + 0.5', 1],
    ['(1 < 2) + (3 < 4)', 2],
  ])('%s = %d', (src, want) => {
    expect(ev(src)).toBe(want);
  });

  it('refuses chained comparisons with a hint', () => {
    const e = errorOf('1 < 2 < 3');
    expect(e.message).toMatch(/can't be chained/);
    expect(e.position).toBe(6);
  });
});

describe('formula: aliases for model-written formulas', () => {
  it.each([
    ['2 × 3', 6],
    ['6 ÷ 2', 3],
    ['5 − 2', 3],
    ['2 ** 3', 8],
    ['1 = 1', 1],
    ['1 <> 2', 1],
    ['2 ≤ 3', 1],
    ['3 ≥ 4', 0],
    ['3 ≠ 4', 1],
  ])('%s = %d', (src, want) => {
    expect(ev(src)).toBe(want);
  });
});

describe('formula: functions', () => {
  it.each([
    ['min(3, 1, 2)', 1],
    ['max(3, 1, 2)', 3],
    ['max(5)', 5],
    ['round(2.345, 2)', 2.35],
    ['round(1.005, 2)', 1.01],
    ['round(2.5)', 3],
    ['round(-2.5)', -3],
    ['round(1234.5, -2)', 1200],
    ['floor(2.7)', 2],
    ['floor(-2.1)', -3],
    ['ceil(2.1)', 3],
    ['abs(-4)', 4],
    ['sqrt(16)', 4],
    ['pow(2, 10)', 1024],
    ['log10(1000)', 3],
    ['exp(0)', 1],
    ['ln(1)', 0],
    ['MAX(1, 2)', 2],
    ['Round(2.25, 1)', 2.3],
    ['max(1, min(5, 3)) * 2', 6],
  ])('%s = %d', (src, want) => {
    expect(ev(src)).toBe(want);
  });

  it('ln and exp are inverses', () => {
    expect(ev('ln(exp(2))')).toBeCloseTo(2, 12);
  });

  it('roundTo never returns -0 and keeps non-finite values', () => {
    expect(Object.is(roundTo(-0.4), 0)).toBe(true);
    expect(roundTo(Infinity, 2)).toBe(Infinity);
    expect(roundTo(1.5, NaN)).toBeNaN();
    expect(roundTo(1e-7, 8)).toBe(1e-7);
    expect(roundTo(123456789.123, 2)).toBe(123456789.12);
  });
});

describe('formula: if()', () => {
  it('picks a branch by truthiness', () => {
    expect(ev('if(1, 10, 20)')).toBe(10);
    expect(ev('if(0, 10, 20)')).toBe(20);
    expect(ev('if(x > 2, 10, 20)', { x: 3 })).toBe(10);
    expect(ev('if(-1, 10, 20)')).toBe(10);
  });

  it('only evaluates the chosen branch (lazy)', () => {
    // "missing" is a known id with no value: evaluating it would throw.
    const f = compileFormula('if(flag, 2, missing)', ['flag', 'missing']);
    expect(f({ flag: 1 })).toBe(2);
    expect(() => f({ flag: 0 })).toThrow(FormulaError);
    expect(ev('if(x == 0, 0, 1 / x)', { x: 0 })).toBe(0);
  });

  it('propagates a NaN condition', () => {
    expect(ev('if(0 / 0, 1, 2)')).toBeNaN();
  });
});

describe('formula: division by zero and other non-finite results', () => {
  it('follows IEEE arithmetic instead of throwing', () => {
    expect(ev('1 / 0')).toBe(Infinity);
    expect(ev('-1 / 0')).toBe(-Infinity);
    expect(ev('0 / 0')).toBeNaN();
    expect(ev('5 % 0')).toBeNaN();
    expect(ev('sqrt(-1)')).toBeNaN();
    expect(ev('log10(0)')).toBe(-Infinity);
  });
});

describe('formula: identifiers', () => {
  it('reads variables and reports the ids it uses', () => {
    const f = compileFormula('a + b * a', ['a', 'b', 'c']);
    expect(f({ a: 2, b: 3, c: 100 })).toBe(8);
    expect(f.refs).toEqual(['a', 'b']);
    expect(compileFormula('2 + 2', ['a']).refs).toEqual([]);
  });

  it('rejects unknown names at compile time with a suggestion', () => {
    const e = errorOf('principal * rat', ['principal', 'rate']);
    expect(e.message).toContain('Unknown name "rat"');
    expect(e.message).toContain('Did you mean "rate"?');
    expect(e.message).toContain('position 13');
    expect(e.position).toBe(12);
    expect(errorOf('Rate * 2', ['rate']).message).toContain('Did you mean "rate"?');
  });

  it('is case-sensitive for ids', () => {
    expect(() => compileFormula('Rate', ['rate'])).toThrow(FormulaError);
  });

  it('does not read inherited object properties', () => {
    const f = compileFormula('toString', ['toString']);
    expect(() => f({})).toThrow(/No value for "toString"/);
  });

  it('explains a function used without parentheses', () => {
    expect(errorOf('max + 1').message).toMatch(/"max" is a function/);
  });
});

describe('formula: syntax errors', () => {
  it.each<[string, RegExp, number]>([
    ['', /empty/, 0],
    ['   ', /empty/, 0],
    ['2 +', /Expected a value after "\+"/, 3],
    ['1 + * 2', /Expected a value after "\+"/, 4],
    ['(2 + 3', /Missing "\)" to close the "\(" at position 1/, 6],
    ['2 + 3)', /Unexpected "\)"/, 5],
    ['2 3', /Missing an operator before "3"/, 2],
    ['2x', /Missing an operator before "x"/, 1],
    ['2 (3)', /Missing an operator before "\("/, 2],
    ['2 $ 3', /Unexpected character "\$"/, 2],
    ['1, 2', /commas only separate function arguments/, 1],
    ['* 2', /Expected a number, name or "\("/, 0],
    ['max(1, 2', /Missing "\)" to close max\(/, 8],
    ['50 %', /% is the remainder operator/, 4],
  ])('%j fails', (src, message, position) => {
    const e = errorOf(src, ['x']);
    expect(e.message).toMatch(message);
    expect(e.position).toBe(position);
  });

  it('checks function names and argument counts', () => {
    expect(errorOf('sum(1, 2)').message).toMatch(/Unknown function "sum"/);
    expect(errorOf('sqr(4)').message).toContain('Did you mean "sqrt"?');
    expect(errorOf('round()').message).toMatch(/round\(\) takes 1 or 2 arguments but got 0/);
    expect(errorOf('if(1, 2)').message).toMatch(/if\(\) takes 3 arguments but got 2/);
    expect(errorOf('min()').message).toMatch(/min\(\) takes at least 1 argument/);
    expect(errorOf('sqrt(1, 2)').message).toMatch(/sqrt\(\) takes 1 argument but got 2/);
  });

  it('never evaluates code', () => {
    expect(() => compileFormula('constructor.constructor("return 1")()', [])).toThrow(FormulaError);
    expect(() => compileFormula('this', [])).toThrow(FormulaError);
  });
});
