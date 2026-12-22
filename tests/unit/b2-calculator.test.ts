import { describe, expect, it } from 'vitest';
import { parseBlock, scanFencedBlocks, type CalculatorSpec } from '@/doc/spec';
import { SAMPLE_DOC } from '@/lib/sample';
import {
  clampInput,
  compileCalculator,
  defaultValues,
  evaluateCalculator,
  inputDecimals,
  inputStep,
  isSlider,
  niceStep,
  type OutputResult,
} from '@/doc/blocks/parts/calculator';
import { decimalsOf, formatNumber, formatValue, parseTyped, unitSuffix } from '@/doc/blocks/parts/format';

function calculatorFrom(markdown: string): CalculatorSpec {
  const block = scanFencedBlocks(markdown).find((b) => b.lang === 'calculator');
  if (!block) throw new Error('no calculator block');
  const res = parseBlock('calculator', block.body);
  if (!res.ok) throw new Error(res.error);
  return res.spec;
}

const spec = (outputs: CalculatorSpec['outputs'], inputs: CalculatorSpec['inputs'] = [{ id: 'a', label: 'A', value: 2 }]): CalculatorSpec => ({
  title: 'Test',
  inputs,
  outputs,
});

const values = (results: OutputResult[]) => results.map((r) => (r.ok ? r.value : r.error));

describe('sample compound-interest calculator', () => {
  const calc = calculatorFrom(SAMPLE_DOC.content);
  const compiled = compileCalculator(calc);
  const results = evaluateCalculator(compiled, defaultValues(calc));

  it('compiles every formula', () => {
    expect(compiled.every((c) => c.formula && !c.error)).toBe(true);
  });

  it('matches the figures quoted in the document with its defaults', () => {
    const [total, paidIn, growth, share] = results.map((r) => (r.ok ? r.value : NaN));
    expect(Math.round(total)).toBe(325159);
    expect(paidIn).toBe(82000);
    expect(Math.round(growth)).toBe(243159);
    expect(share.toFixed(1)).toBe('74.8');
  });

  it('formats them the way the block shows them', () => {
    const out = calc.outputs.map((o, i) => {
      const r = results[i];
      return r.ok ? formatValue(r.value, { prefix: o.prefix, unit: o.unit, decimals: o.decimals }, 'en-US') : r.error;
    });
    expect(out).toEqual(['$325,159', '$82,000', '$243,159', '74.8%']);
  });

  it('handles a zero rate through the lazy if() branch', () => {
    const r = evaluateCalculator(compiled, { ...defaultValues(calc), rate: 0 });
    expect(r[0]).toEqual({ ok: true, value: 10000 + 200 * 30 * 12 });
  });
});

describe('gallery loan calculator', () => {
  const loan: CalculatorSpec = {
    title: 'Loan payment',
    inputs: [
      { id: 'amount', label: 'Loan', value: 250000, min: 10000, max: 1000000, step: 5000, prefix: '$', kind: 'slider' },
      { id: 'rate', label: 'Rate', value: 5, min: 0, max: 12, step: 0.1, unit: '%', kind: 'slider' },
      { id: 'years', label: 'Term', value: 25, unit: 'years' },
    ],
    outputs: [
      {
        id: 'pay',
        label: 'Monthly payment',
        formula: 'if(rate == 0, amount / (years * 12), amount * (rate / 1200) / (1 - (1 + rate / 1200) ^ (-years * 12)))',
        prefix: '$',
        decimals: 0,
        highlight: true,
      },
      { label: 'Total interest', formula: 'pay * years * 12 - amount', prefix: '$', decimals: 0 },
    ],
  };

  it('computes a standard amortised payment', () => {
    const [pay, interest] = values(evaluateCalculator(compileCalculator(loan), defaultValues(loan))) as number[];
    expect(Math.round(pay)).toBe(1461);
    expect(Math.round(interest)).toBe(188443);
  });

  it('knows which inputs are sliders and how they step', () => {
    expect(loan.inputs.map(isSlider)).toEqual([true, true, false]);
    expect(inputStep(loan.inputs[1])).toBe(0.1);
    expect(inputDecimals(loan.inputs[1])).toBe(1);
    expect(inputStep(loan.inputs[2])).toBe(1);
  });
});

describe('calculator: per-output errors', () => {
  it('keeps going when one formula is broken', () => {
    const r = evaluateCalculator(
      compileCalculator(spec([
        { label: 'Bad', formula: 'a +' },
        { label: 'Good', formula: 'a * 3' },
      ])),
      { a: 2 },
    );
    expect(r[0]).toMatchObject({ ok: false });
    expect(r[1]).toEqual({ ok: true, value: 6 });
  });

  it('explains a result that uses a later result or itself', () => {
    const compiled = compileCalculator(
      spec([
        { id: 'x', label: 'X', formula: 'y + 1' },
        { id: 'y', label: 'Y', formula: 'a * 2' },
        { id: 'z', label: 'Z', formula: 'z + 1' },
      ]),
    );
    expect(compiled[0].error).toMatch(/“y” is calculated further down/);
    expect(compiled[1].error).toBeUndefined();
    expect(compiled[2].error).toMatch(/uses its own result “z”/);
  });

  it('marks results that depend on a failed result', () => {
    const r = evaluateCalculator(
      compileCalculator(
        spec([
          { id: 'x', label: 'X', formula: 'nope * 2' },
          { label: 'Uses X', formula: 'x + 1' },
        ]),
      ),
      { a: 1 },
    );
    expect(r[0]).toMatchObject({ ok: false, error: expect.stringContaining('Unknown name “nope”') });
    expect(r[1]).toEqual({ ok: false, error: 'Needs “x”, which could not be calculated' });
  });

  it('lets non-finite values flow instead of failing', () => {
    const r = evaluateCalculator(compileCalculator(spec([{ id: 'q', label: 'Q', formula: 'a / 0' }, { label: 'R', formula: 'q - q' }])), { a: 1 });
    expect(r[0]).toEqual({ ok: true, value: Infinity });
    expect(r[1].ok && Number.isNaN(r[1].value)).toBe(true);
  });
});

describe('calculator inputs', () => {
  it('picks nice slider steps', () => {
    expect(niceStep(100)).toBe(0.5);
    expect(niceStep(1000)).toBe(5);
    expect(niceStep(990000)).toBe(5000);
    expect(niceStep(15)).toBe(0.1);
    expect(niceStep(0)).toBe(1);
  });

  it('clamps typed values to the bounds and step precision', () => {
    const rate = { id: 'rate', label: 'Rate', value: 7, min: 0, max: 15, step: 0.5 };
    expect(clampInput(rate, 99)).toBe(15);
    expect(clampInput(rate, -3)).toBe(0);
    expect(clampInput(rate, 7.25)).toBe(7.3);
    const free = { id: 'f', label: 'Free', value: 200 };
    expect(clampInput(free, 212.345)).toBe(212.345);
  });
});

describe('number formatting', () => {
  it('formats values with prefixes, units and signs', () => {
    expect(formatValue(1234.5, { prefix: '$', decimals: 2 }, 'en-US')).toBe('$1,234.50');
    expect(formatValue(-1200, { prefix: '$', decimals: 0 }, 'en-US')).toBe('\u2212$1,200');
    expect(formatValue(10.2, { unit: 'years', decimals: 1 }, 'en-US')).toBe('10.2\u00a0years');
    expect(formatValue(7.5, { unit: '%' }, 'en-US')).toBe('7.5%');
    expect(formatValue(100, { prefix: 'USD' }, 'en-US')).toBe('USD\u00a0100');
    expect(formatValue(200, { prefix: '$', unit: '/month' }, 'en-US')).toBe('$200/month');
    expect(formatValue(-0.0001, { decimals: 2 }, 'en-US')).toBe('0.00');
  });

  it('chooses automatic precision by magnitude', () => {
    expect(formatNumber(325159.27, undefined, 'en-US')).toBe('325,159');
    expect(formatNumber(42.25, undefined, 'en-US')).toBe('42.3');
    expect(formatNumber(4.256, undefined, 'en-US')).toBe('4.26');
    expect(formatNumber(0.12345, undefined, 'en-US')).toBe('0.123');
  });

  it('counts decimals and spaces units', () => {
    expect(decimalsOf(0.25)).toBe(2);
    expect(decimalsOf(1e-7)).toBe(7);
    expect(decimalsOf(40)).toBe(0);
    expect(unitSuffix('%')).toBe('%');
    expect(unitSuffix('kg')).toBe('\u00a0kg');
    expect(unitSuffix('x')).toBe('x');
  });

  it('parses typed numbers leniently', () => {
    expect(parseTyped('1,250.5', 'en-US')).toBe(1250.5);
    expect(parseTyped('$300', 'en-US')).toBe(300);
    expect(parseTyped(' 7 % ', 'en-US')).toBe(7);
    expect(parseTyped('\u22124', 'en-US')).toBe(-4);
    expect(parseTyped('7,5', 'en-US')).toBe(7.5);
    expect(parseTyped('10.000,5', 'de-DE')).toBe(10000.5);
    expect(parseTyped('abc', 'en-US')).toBeNull();
    expect(parseTyped('', 'en-US')).toBeNull();
  });
});
