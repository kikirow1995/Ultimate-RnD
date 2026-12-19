/**
 * Calculator inputs: an editable number field (prefix and unit drawn around the digits) and,
 * when the input has a range, a slider with a value bubble that follows the thumb.
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { cn, clamp } from '@/lib/utils';
import { clampInput, inputDecimals, inputStep, isSlider, type CalcInput } from './calculator';
import { decimalSeparator, decimalsOf, formatNumber, formatValue, parseTyped, prefixText, unitSuffix } from './format';

interface InputProps {
  input: CalcInput;
  value: number;
  onChange: (value: number) => void;
}

/** Decimal places to show: the input's own precision, or more if someone typed more. */
const shownDecimals = (input: CalcInput, value: number) => Math.min(6, Math.max(inputDecimals(input), decimalsOf(value)));

/** The value as someone would type it: no grouping, plain minus, local decimal mark. */
function editableText(value: number, decimals: number): string {
  const fixed = Number(value.toFixed(decimals)).toString();
  return fixed.replace('.', decimalSeparator());
}

export function CalcInputRow({ input, value, onChange }: InputProps) {
  const id = useId();
  const slider = isSlider(input);
  const units = [input.prefix?.trim(), input.unit?.trim()].filter(Boolean).join(', ');
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="min-w-0 text-[14px] leading-snug font-medium text-fg">
          {input.label}
          {units && <span className="sr-only"> ({units})</span>}
        </label>
        <NumberField id={id} input={input} value={value} onChange={onChange} />
      </div>
      {slider && <RangeSlider input={input} value={value} onChange={onChange} />}
    </div>
  );
}

function NumberField({ id, input, value, onChange }: InputProps & { id: string }) {
  // While editing we show exactly what was typed; otherwise the grouped, formatted value.
  const [draft, setDraft] = useState<string | null>(null);
  const decimals = shownDecimals(input, value);
  const text = draft ?? formatNumber(value, decimals);
  const prefix = prefixText(input.prefix);
  const unit = unitSuffix(input.unit);

  const commit = () => {
    if (draft === null) return;
    const n = parseTyped(draft);
    if (n !== null) onChange(clampInput(input, n));
    setDraft(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commit();
      e.currentTarget.select();
    } else if (e.key === 'Escape' && draft !== null) {
      e.stopPropagation();
      setDraft(null);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = inputStep(input) * (e.shiftKey ? 10 : 1);
      const next = clampInput(input, value + (e.key === 'ArrowUp' ? step : -step));
      onChange(next);
      setDraft(editableText(next, shownDecimals(input, next)));
    }
  };

  return (
    <div
      className={cn(
        'flex h-10 shrink-0 cursor-text items-center rounded-xl border border-line bg-surface px-3 text-[15px] shadow-[0_1px_0_0_var(--line)] transition-[border-color,box-shadow]',
        'hover:border-line-strong focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_22%,transparent)]',
      )}
    >
      {prefix && (
        <span aria-hidden className="pr-0.5 whitespace-pre text-fg-subtle">
          {prefix}
        </span>
      )}
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onFocus={(e) => {
          setDraft(editableText(value, decimals));
          const el = e.currentTarget;
          // select() also focuses (Chrome): skip it if focus has already moved on (fast Tab),
          // or the field would pull focus back and trap the keyboard.
          requestAnimationFrame(() => {
            if (document.activeElement === el) el.select();
          });
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseTyped(e.target.value);
          if (n !== null) onChange(clampInput(input, n));
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
        style={{ width: `${Math.max(2, text.length) + 0.6}ch` }}
        className="max-w-[11ch] min-w-0 bg-transparent text-right font-semibold text-fg tabular outline-none"
      />
      {unit && (
        <span aria-hidden className="pl-0.5 whitespace-pre text-fg-subtle">
          {unit}
        </span>
      )}
    </div>
  );
}

const THUMB = 24;

const rangeClass = cn(
  'relative block h-9 w-full cursor-pointer appearance-none bg-transparent outline-none touch-pan-y',
  '[&::-webkit-slider-runnable-track]:h-9 [&::-webkit-slider-runnable-track]:bg-transparent',
  '[&::-webkit-slider-thumb]:mt-1.5 [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full',
  '[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent [&::-webkit-slider-thumb]:bg-white',
  '[&::-webkit-slider-thumb]:shadow-[0_1px_2px_rgb(0_0_0/0.2),0_4px_12px_rgb(0_0_0/0.18)] [&::-webkit-slider-thumb]:transition-transform',
  '[&:active::-webkit-slider-thumb]:scale-110 [&:focus-visible::-webkit-slider-thumb]:shadow-[0_0_0_5px_color-mix(in_oklab,var(--accent)_30%,transparent)]',
  '[&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2',
  '[&::-moz-range-thumb]:border-accent [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_2px_8px_rgb(0_0_0/0.25)]',
  '[&:focus-visible::-moz-range-thumb]:shadow-[0_0_0_5px_color-mix(in_oklab,var(--accent)_30%,transparent)]',
);

function RangeSlider({ input, value, onChange }: InputProps) {
  const [active, setActive] = useState(false);
  const min = input.min ?? 0;
  const max = input.max ?? 1;
  const decimals = shownDecimals(input, value);
  const style = { prefix: input.prefix, unit: input.unit };
  const label = formatValue(value, { ...style, decimals });
  const t = clamp((value - min) / (max - min), 0, 1);
  // Centre of the thumb: the thumb travels inside the track, not past its ends.
  const at = `calc(${t * 100}% + ${(0.5 - t) * THUMB}px)`;

  return (
    <div className="relative">
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-surface-3" />
        <div aria-hidden className="pointer-events-none absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-accent-gradient" style={{ width: at }} />
        <input
          type="range"
          min={min}
          max={max}
          step={inputStep(input)}
          value={value}
          aria-label={input.label}
          aria-valuetext={label}
          onChange={(e) => onChange(clampInput(input, Number(e.target.value)))}
          onPointerDown={() => setActive(true)}
          onPointerUp={() => setActive(false)}
          onPointerCancel={() => setActive(false)}
          onKeyDown={() => setActive(true)}
          onBlur={() => setActive(false)}
          className={rangeClass}
        />
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute bottom-full z-[2] -translate-x-1/2 rounded-lg bg-fg px-2 py-1 text-[12.5px] font-semibold whitespace-nowrap text-surface tabular shadow-lg transition-[opacity,translate] duration-150',
            'after:absolute after:top-full after:left-1/2 after:-translate-x-1/2 after:border-[5px] after:border-transparent after:border-t-fg',
            active ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
          )}
          style={{ left: at }}
        >
          {label}
        </span>
      </div>
      <div aria-hidden className="-mt-1 flex justify-between text-[11.5px] text-fg-faint tabular">
        <span>{formatValue(min, { ...style, decimals: decimalsOf(min) })}</span>
        <span>{formatValue(max, { ...style, decimals: decimalsOf(max) })}</span>
      </div>
    </div>
  );
}
