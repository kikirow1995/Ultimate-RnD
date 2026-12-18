/**
 * Calculator model: compiles every output formula once (inputs and earlier outputs are in
 * scope), then recomputes all results in order whenever an input changes. Problems stay
 * per output: one bad formula never stops the others.
 */
import type { CalculatorSpec } from '../../spec';
import { compileFormula, FormulaError, type CompiledFormula } from '../../formula';
import { decimalsOf } from './format';

export type CalcInput = CalculatorSpec['inputs'][number];
export type CalcOutput = CalculatorSpec['outputs'][number];
export type CalcValues = Record<string, number>;

export interface CompiledOutput {
  output: CalcOutput;
  formula?: CompiledFormula;
  /** Why the formula cannot run (syntax, unknown name, uses a later result). */
  error?: string;
}

export type OutputResult = { ok: true; value: number } | { ok: false; error: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function compileCalculator(spec: CalculatorSpec): CompiledOutput[] {
  const inputIds = spec.inputs.map((i) => i.id);
  const outputIds = spec.outputs.flatMap((o) => (o.id ? [o.id] : []));
  const inScope = new Set(inputIds);
  return spec.outputs.map((output) => {
    try {
      const formula = compileFormula(output.formula, [...inputIds, ...outputIds]);
      const late = formula.refs.find((r) => !inScope.has(r));
      if (late)
        throw new FormulaError(
          late === output.id
            ? `The formula uses its own result "${late}"`
            : `"${late}" is calculated further down; results can only use the inputs and the results above them`,
        );
      return { output, formula };
    } catch (e) {
      return { output, error: messageOf(e) };
    } finally {
      if (output.id) inScope.add(output.id);
    }
  });
}

/** Results in output order. Later outputs see earlier results by id. */
export function evaluateCalculator(compiled: readonly CompiledOutput[], inputs: CalcValues): OutputResult[] {
  const vars: CalcValues = { ...inputs };
  const failed = new Set<string>();
  return compiled.map(({ output, formula, error }) => {
    let result: OutputResult;
    if (!formula) result = { ok: false, error: error ?? 'This formula could not be read' };
    else {
      const blocked = formula.refs.find((r) => failed.has(r));
      if (blocked) result = { ok: false, error: `Needs "${blocked}", which could not be calculated` };
      else {
        try {
          result = { ok: true, value: formula(vars) };
        } catch (e) {
          result = { ok: false, error: messageOf(e) };
        }
      }
    }
    if (output.id) {
      if (result.ok) vars[output.id] = result.value;
      else failed.add(output.id);
    }
    return result;
  });
}

export function defaultValues(spec: CalculatorSpec): CalcValues {
  return Object.fromEntries(spec.inputs.map((i) => [i.id, i.value]));
}

/** Slider when min and max are given (unless kind is "number"); a number field otherwise. */
export function isSlider(input: CalcInput): input is CalcInput & { min: number; max: number } {
  return input.kind !== 'number' && input.min !== undefined && input.max !== undefined && input.max > input.min;
}

/** A "nice" step (1, 2 or 5 × 10^k) giving roughly 100-250 slider positions. */
export function niceStep(range: number): number {
  if (!(range > 0)) return 1;
  const raw = range / 200;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow;
}

export function inputStep(input: CalcInput): number {
  if (input.step !== undefined && input.step > 0) return input.step;
  if (isSlider(input)) return niceStep(input.max - input.min);
  return 10 ** -decimalsOf(input.value);
}

/** Decimal places to show for an input's value. */
export function inputDecimals(input: CalcInput): number {
  return Math.min(6, Math.max(decimalsOf(inputStep(input)), decimalsOf(input.value)));
}

/**
 * Keep a typed value inside the input's bounds. Sliders and inputs with an explicit step
 * also keep the step's precision; free number fields keep what was typed (up to 6 places).
 */
export function clampInput(input: CalcInput, value: number): number {
  let v = value;
  if (input.min !== undefined) v = Math.max(input.min, v);
  if (input.max !== undefined) v = Math.min(input.max, v);
  const d = isSlider(input) || input.step !== undefined ? inputDecimals(input) : 6;
  return Number(v.toFixed(d));
}
