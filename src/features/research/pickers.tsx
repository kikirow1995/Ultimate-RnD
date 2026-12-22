import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Ban, Check, ChevronsUpDown } from 'lucide-react';
import type { Effort } from '@/types';
import { Sheet } from '@/components/ui';
import { HOSTED } from '@/lib/hosted';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/hooks';
import { EFFORT_INFO, EFFORT_ORDER, effortFor, type ModelFamily } from '@/lib/models';
import { useModelChoices, useModelInfo, type PickerModel } from '@/lib/modelsLive';
import { effortRangeLabel, formatContext, priceLabel } from './lib/modelFormat';
import { AnchoredPopover } from './ui/AnchoredPopover';

/* ───────────── Model glyph ───────────── */

const FAMILY_HUE: Record<ModelFamily, number> = { fable: 268, mythos: 322, opus: 22, sonnet: 208, haiku: 152, other: 220 };

/** A small rounded tile tinted by model family, with its initial. */
export function ModelGlyph({ family, name, size = 32, className }: { family: ModelFamily; name: string; size?: number; className?: string }) {
  const h = FAMILY_HUE[family];
  const letter = name.replace(/^Claude\s+/i, '').charAt(0).toUpperCase() || '•';
  return (
    <span
      className={cn('grid shrink-0 place-items-center font-semibold text-white', className)}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        fontSize: size * 0.42,
        background: `linear-gradient(140deg, hsl(${h} 92% 66%), hsl(${(h + 28) % 360} 78% 42%))`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 8px -2px hsl(${h} 80% 40% / 0.6)`,
      }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

/* ───────────── Model list ───────────── */

function ModelOption({ m, selected, onPick }: { m: PickerModel; selected: boolean; onPick: (id: string) => void }) {
  const unavailable = m.available === false;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-disabled={unavailable || undefined}
      tabIndex={selected ? 0 : -1}
      data-model-option
      onClick={() => !unavailable && onPick(m.id)}
      className={cn(
        'flex w-full items-start gap-3 rounded-[14px] px-3 py-3 text-left outline-none transition-colors',
        selected ? 'bg-accent-soft' : 'hover:bg-surface-2 focus-visible:bg-surface-2',
        'focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
        unavailable && 'cursor-not-allowed opacity-55 hover:bg-transparent',
      )}
    >
      <ModelGlyph family={m.family} name={m.name} size={34} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[14.5px] font-semibold text-fg">{m.name}</span>
          {(m.badge || m.deprecated) && (
            <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">{m.badge ?? 'Retiring'}</span>
          )}
        </span>
        <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">{m.blurb}</span>
        {m.note && <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-subtle">{m.note}</span>}
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-fg-subtle tabular">
          {!HOSTED && <span>{priceLabel(m)} per M tokens</span>}
          <span>{formatContext(m.contextWindow)} context</span>
          <span>{effortRangeLabel(m.efforts)}</span>
        </span>
        {unavailable && (
          <span className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-warning">
            <Ban size={13} aria-hidden />
            Not available with your key
          </span>
        )}
      </span>
      <Check size={18} strokeWidth={2.4} className={cn('mt-1 shrink-0 text-accent-ink', !selected && 'invisible')} aria-hidden />
    </button>
  );
}

function ModelList({ value, without, onPick, label }: { value?: string; without?: string; onPick: (id: string) => void; label: string }) {
  const choices = useModelChoices().filter((c) => c.id !== without);
  const ref = useRef<HTMLDivElement>(null);
  const featured = choices.filter((c) => c.featured);
  const more = choices.filter((c) => !c.featured);

  useEffect(() => {
    const t = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      (el.querySelector<HTMLElement>('[aria-selected="true"]') ?? el.querySelector<HTMLElement>('[data-model-option]:not([aria-disabled])'))?.focus({ preventScroll: false });
    }, 40);
    return () => clearTimeout(t);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[data-model-option]:not([aria-disabled])') ?? [])];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
  };

  return (
    <div ref={ref} role="listbox" aria-label={label} onKeyDown={onKeyDown} className="flex flex-col gap-0.5">
      {featured.map((m) => (
        <ModelOption key={m.id} m={m} selected={m.id === value} onPick={onPick} />
      ))}
      {more.length > 0 && (
        <>
          <div className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-[0.08em] text-fg-subtle uppercase" role="presentation">
            More models on your key
          </div>
          {more.map((m) => (
            <ModelOption key={m.id} m={m} selected={m.id === value} onPick={onPick} />
          ))}
        </>
      )}
    </div>
  );
}

/* ───────────── ModelSelect ───────────── */

/**
 * Model picker: featured models (with badge, blurb, price per MTok) plus any extra models
 * the key can use (settings.liveModels). Shows availability when live data exists.
 */
export function ModelSelect({
  value,
  onChange,
  label,
  help,
  className,
}: {
  value: string;
  onChange: (modelId: string) => void;
  label?: string;
  help?: string;
  className?: string;
}) {
  const info = useModelInfo(value);
  const choices = useModelChoices();
  const isDesktop = useMediaQuery('(min-width: 640px)');
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current: PickerModel = choices.find((c) => c.id === value) ?? { ...info, available: null };
  const unavailable = current.available === false;

  const close = useCallback(() => setOpen(false), []);
  const pick = (modelId: string) => {
    onChange(modelId);
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };
  const listLabel = label ? `${label}: choose a model` : 'Choose a model';

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <span id={`${id}-label`} className="text-[13px] font-medium text-fg-muted">
          {label}
        </span>
      )}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={label ? `${id}-label ${id}-value` : `${id}-value`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          'group flex min-h-[54px] w-full items-center gap-3 rounded-[14px] border bg-surface-2 px-3 py-2 text-left transition-[border-color,background,box-shadow]',
          'hover:border-line-strong hover:bg-surface-3/60',
          open ? 'border-accent/60 shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)]' : 'border-line',
          unavailable && 'border-warning/50',
        )}
      >
        <ModelGlyph family={current.family} name={current.name} size={32} />
        <span id={`${id}-value`} className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold text-fg">{current.name}</span>
            {current.badge && (
              <span className="hidden shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[10.5px] font-semibold text-fg-muted min-[400px]:inline">
                {current.badge}
              </span>
            )}
          </span>
          <span className={cn('block truncate text-[12px] tabular', unavailable ? 'font-medium text-warning' : 'text-fg-subtle')}>
            {unavailable ? 'Not available with your key' : HOSTED ? current.blurb : `${priceLabel(current)} per M tokens · ${formatContext(current.contextWindow)} context`}
          </span>
        </span>
        <ChevronsUpDown size={16} className="shrink-0 text-fg-subtle transition-colors group-hover:text-fg-muted" aria-hidden />
      </button>
      {help && <p className="text-[12.5px] leading-relaxed text-fg-subtle">{help}</p>}
      {isDesktop ? (
        <AnchoredPopover open={open} anchorRef={triggerRef} onClose={close} label={listLabel} minWidth={400}>
          <ModelList value={value} onPick={pick} label={listLabel} />
        </AnchoredPopover>
      ) : (
        <Sheet open={open} onClose={close} title={label ?? 'Choose a model'} description={HOSTED ? 'If your plan doesn’t include the one you pick, Claude uses the closest it has.' : 'Prices are per million tokens, input / output.'} size="md" bodyClassName="px-3 pb-[max(16px,var(--safe-bottom))]">
          {open && <ModelList value={value} onPick={pick} label={listLabel} />}
        </Sheet>
      )}
    </div>
  );
}

/** The list of models on its own, for picking another one to carry on with. */
export function ModelSheet({
  open,
  without,
  title,
  description,
  onPick,
  onClose,
}: {
  open: boolean;
  /** The model to leave out: the one being replaced. */
  without: string;
  title: string;
  description?: string;
  onPick: (modelId: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} description={description} size="md" bodyClassName="px-3 pb-[max(16px,var(--safe-bottom))]">
      {open && <ModelList without={without} onPick={onPick} label={title} />}
    </Sheet>
  );
}

/* ───────────── EffortPicker ───────────── */

function EffortMeter({ level, selected }: { level: number; selected: boolean }) {
  return (
    <span className="flex h-4 items-end gap-[2.5px]" aria-hidden>
      {EFFORT_ORDER.map((_, i) => (
        <span
          key={i}
          className={cn('w-[3px] rounded-full transition-colors', i <= level ? (selected ? 'bg-accent' : 'bg-fg-subtle') : 'bg-line-strong')}
          style={{ height: 5 + i * 2.75 }}
        />
      ))}
    </span>
  );
}

/** Effort levels supported by `modelId` (segmented control with descriptions). */
export function EffortPicker({
  value,
  onChange,
  modelId,
  className,
}: {
  value: Effort;
  onChange: (effort: Effort) => void;
  modelId: string;
  className?: string;
}) {
  const info = useModelInfo(modelId);
  const levels = EFFORT_ORDER.filter((e) => info.efforts.includes(e));
  const effective = effortFor(info, value);
  const groupRef = useRef<HTMLDivElement>(null);

  if (!levels.length || !effective) {
    return (
      <p className={cn('rounded-[14px] border border-dashed border-line-strong px-3.5 py-3 text-[13px] leading-snug text-fg-subtle', className)}>
        {info.name} has no effort setting. It decides how much to think on its own.
      </p>
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = levels.indexOf(effective);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(levels.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, i - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = levels.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(levels[next]);
    requestAnimationFrame(() => groupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };

  return (
    <div className={className}>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-label={`Effort for ${info.name}`}
        onKeyDown={onKeyDown}
        className="grid gap-1 min-[360px]:gap-1.5"
        style={{ gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` }}
      >
        {levels.map((e) => {
          const selected = e === effective;
          return (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              title={EFFORT_INFO[e].help}
              onClick={() => onChange(e)}
              className={cn(
                'flex min-h-[60px] min-w-0 flex-col items-center gap-1.5 rounded-[12px] border px-0.5 pt-2.5 pb-2 transition-[border-color,background,color,box-shadow]',
                selected
                  ? 'border-accent/55 bg-accent-soft text-fg shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_10%,transparent)]'
                  : 'border-line bg-surface-2 text-fg-subtle hover:border-line-strong hover:text-fg-muted',
              )}
            >
              <EffortMeter level={EFFORT_ORDER.indexOf(e)} selected={selected} />
              {/* "Extra high" takes two lines where five tiles share a phone's width. */}
              <span className="max-w-full text-center text-[10.5px] leading-[1.15] font-semibold min-[360px]:text-[11px] sm:text-[12px]">{EFFORT_INFO[e].label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-[13px] leading-snug text-fg-muted" aria-live="polite">
        <span className="font-semibold text-fg">{EFFORT_INFO[effective].short}.</span> {EFFORT_INFO[effective].help}
      </p>
      {effective !== value && (
        <p className="mt-1 text-[12.5px] text-warning">
          {info.name} doesn’t offer {EFFORT_INFO[value].label.toLowerCase()} effort, so {EFFORT_INFO[effective].label.toLowerCase()} is used.
        </p>
      )}
    </div>
  );
}
