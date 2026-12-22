import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { cn } from '@/lib/utils';

const control =
  'w-full rounded-[14px] border border-line bg-surface-2 text-fg placeholder:text-fg-subtle transition-[border-color,box-shadow,background] outline-none focus:border-[var(--focus-ring)] focus:bg-surface focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_16%,transparent)] disabled:opacity-60';

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
  action,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
  /** Element shown at the right of the label row. */
  action?: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {(label || action) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg-muted">
              {label}
            </label>
          )}
          {action}
        </div>
      )}
      {children}
      {error ? (
        <p className="text-[12.5px] text-danger">{error}</p>
      ) : hint ? (
        <p className="text-[12.5px] leading-relaxed text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: LucideIcon;
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ icon: Icon, trailing, className, ...rest }, ref) {
  return (
    <div className="relative">
      {Icon && <Icon size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />}
      <input ref={ref} className={cn(control, 'h-11 px-3.5', Icon && 'pl-10', trailing && 'pr-11', className)} {...rest} />
      {trailing && <div className="absolute top-1/2 right-1.5 -translate-y-1/2">{trailing}</div>}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grow with content up to this many px. */
  maxHeight?: number;
  autoGrow?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, autoGrow = true, maxHeight = 320, value, onChange, ...rest },
  ref,
) {
  const inner = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => inner.current as HTMLTextAreaElement);
  useEffect(() => {
    const el = inner.current;
    if (!el || !autoGrow) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, maxHeight)}px`;
  }, [value, autoGrow, maxHeight]);
  return (
    <textarea
      ref={inner}
      value={value}
      onChange={onChange}
      className={cn(control, 'block resize-none px-3.5 py-3 leading-relaxed', className)}
      {...rest}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(control, 'h-11 appearance-none pr-10 pl-3.5', className)} {...rest}>
        {children}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
    </div>
  );
});

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  className,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  // Named by its title only; the explanation is a description, so it isn't read out on every press.
  const ownId = useId();
  const sw = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={label ? `${ownId}-t` : undefined}
      aria-describedby={label && description ? `${ownId}-d` : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[30px] w-[50px] shrink-0 items-center rounded-full border transition-colors duration-200 disabled:opacity-50',
        checked ? 'border-transparent bg-accent-gradient' : 'border-[var(--control-edge)] bg-surface-3',
      )}
    >
      <span
        className={cn(
          'absolute top-[3px] left-[3px] size-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.3)] transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]',
          checked && 'translate-x-[20px]',
        )}
      />
    </button>
  );
  if (!label) return <span className={className}>{sw}</span>;
  return (
    <label className={cn('flex cursor-pointer items-center justify-between gap-4', disabled && 'cursor-not-allowed', className)}>
      <span className="min-w-0">
        <span id={`${ownId}-t`} className="block text-[14.5px] font-medium text-fg">
          {label}
        </span>
        {description && (
          <span id={`${ownId}-d`} className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">
            {description}
          </span>
        )}
      </span>
      {sw}
    </label>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: LucideIcon;
  title?: string;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  fullWidth,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  ariaLabel?: string;
}) {
  const values = options.map((o) => o.value);
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={radioGroupKeys(values, value, onChange)}
      className={cn('inline-flex gap-1 rounded-[14px] border border-line bg-surface-2 p-1', fullWidth && 'flex w-full', className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={radioTabIndex(values, value, o.value)}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium whitespace-nowrap transition-all duration-150',
              // Less room at the sides on the narrowest phones, so labels stay on one line.
              size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-9 px-1.5 text-[13.5px] min-[360px]:px-3.5',
              fullWidth && 'flex-1',
              active ? 'bg-surface text-fg shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-1 ring-line' : 'text-fg-subtle hover:text-fg',
            )}
          >
            {Icon && <Icon size={size === 'sm' ? 14 : 15} aria-hidden />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
  label,
  format,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  format?: (v: number) => ReactNode;
}) {
  return (
    <div className="inline-flex h-11 items-center rounded-[14px] border border-line bg-surface-2" role="group" aria-label={label}>
      <button
        type="button"
        aria-label="Decrease"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        className="grid size-11 place-items-center text-fg-muted transition-colors hover:text-fg disabled:opacity-30"
      >
        <Minus size={17} />
      </button>
      <span className="min-w-10 text-center text-[15px] font-semibold tabular text-fg" aria-live="polite">
        {format ? format(value) : value}
      </span>
      <button
        type="button"
        aria-label="Increase"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        className="grid size-11 place-items-center text-fg-muted transition-colors hover:text-fg disabled:opacity-30"
      >
        <Plus size={17} />
      </button>
    </div>
  );
}

export function Slider({
  value,
  onChange,
  min,
  max,
  step = 1,
  ariaLabel,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  ariaLabel?: string;
  className?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cn(
        'h-2 w-full cursor-pointer appearance-none rounded-full bg-surface-3 focus-visible:outline-offset-[10px]',
        '[&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-[var(--control-edge)] [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_2px_8px_rgba(0,0,0,0.35)]',
        '[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-[var(--control-edge)] [&::-moz-range-thumb]:bg-white',
        className,
      )}
      style={{ background: `linear-gradient(90deg, var(--accent) 0%, var(--accent-2) ${pct}%, var(--surface-3) ${pct}%)` }}
    />
  );
}
