/** Month-to-date spend (the hero figure) against an optional monthly budget. */
import { useId, useState, type ReactNode } from 'react';
import { CheckCircle2, DollarSign, TriangleAlert, XCircle, type LucideIcon } from 'lucide-react';
import { Button, Input, Skeleton } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import { budgetLevel, parseBudget, projectMonthEnd, type BudgetLevel } from './aggregate';
import { formatMoney } from '../format';

const STATUS: Record<
  Exclude<BudgetLevel, 'off'>,
  {
    icon: LucideIcon;
    tone: string;
    stroke?: string;
    text: (left: number, over: number) => string;
  }
> = {
  ok: {
    icon: CheckCircle2,
    tone: 'bg-success-soft text-success',
    text: (left) => `On track · ${formatMoney(left)} left`,
  },
  near: {
    icon: TriangleAlert,
    tone: 'bg-warning-soft text-warning',
    stroke: 'var(--warning)',
    text: (left) => `Close to your budget · ${formatMoney(left)} left`,
  },
  over: {
    icon: XCircle,
    tone: 'bg-danger-soft text-danger',
    stroke: 'var(--danger)',
    text: (_left, over) => `Over budget by ${formatMoney(over)}`,
  },
};

/**
 * The budget meter. Its own gradient id, so it never depends on another ring's
 * definition elsewhere in the page (which may be hidden and then paints nothing).
 */
function BudgetRing({ value, stroke, children }: { value: number; stroke?: string; children: ReactNode }) {
  const gradientId = `budget-ring-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const size = 92;
  const width = 7;
  const r = (size - width) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-strong)" strokeWidth={width} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={stroke ?? `url(#${gradientId})`}
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{
            transition: 'stroke-dashoffset 600ms cubic-bezier(0.16,1,0.3,1)',
          }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

function BudgetInput({ budget }: { budget: number }) {
  const set = useSettings((s) => s.set);
  /** What the person is typing; null shows the saved budget. */
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const text = draft ?? (budget ? String(budget) : '');

  const commit = () => {
    if (draft === null) return;
    const value = parseBudget(draft);
    if (value === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(null);
    if (value !== budget) set({ monthlyBudgetUsd: value });
  };

  return (
    <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
      <div className="flex w-full max-w-[200px] flex-col gap-1.5">
        <label htmlFor="usage-budget" className="text-[13px] font-medium text-fg-muted">
          Monthly budget
        </label>
        <Input
          id="usage-budget"
          icon={DollarSign}
          inputMode="decimal"
          placeholder="No budget"
          value={text}
          aria-invalid={invalid || undefined}
          aria-describedby="usage-budget-hint"
          onChange={(e) => {
            setDraft(e.target.value);
            setInvalid(false);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
          className="tabular"
        />
      </div>
      {budget > 0 && (
        <Button
          variant="ghost"
          size="md"
          onClick={() => {
            setDraft(null);
            setInvalid(false);
            set({ monthlyBudgetUsd: 0 });
          }}
        >
          Turn off
        </Button>
      )}
      <p id="usage-budget-hint" className={cn('w-full text-[12.5px] leading-relaxed', invalid ? 'text-danger' : 'text-fg-subtle')}>
        {invalid ? 'Enter an amount in dollars, like 25.' : 'Leave empty or 0 for no budget. You’ll get an alert at 80% and at 100%.'}
      </p>
    </div>
  );
}

export function BudgetCard({ spent }: { spent: number | undefined }) {
  const budget = useSettings((s) => s.monthlyBudgetUsd);
  const amount = spent ?? 0;
  const level = budgetLevel(amount, budget);
  const projected = projectMonthEnd(amount);
  const month = new Date().toLocaleDateString(undefined, { month: 'long' });
  const status = level === 'off' ? null : STATUS[level];
  const ratio = budget > 0 ? amount / budget : 0;

  return (
    <div className="card relative overflow-hidden">
      <div
        className="pointer-events-none absolute -top-32 -left-24 size-80 rounded-full bg-accent-gradient opacity-[0.1] blur-3xl"
        aria-hidden
      />
      <div className="relative xl:grid xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative p-5 sm:p-6">
          <div className="flex items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-fg-muted">Spent in {month}</p>
              {spent === undefined ? (
                <Skeleton className="mt-2 h-12 w-40 rounded-xl" />
              ) : (
                <p className="mt-1 text-[48px] leading-[1.05] font-semibold tracking-[-0.035em] text-fg sm:text-[56px]">
                  {formatMoney(amount)}
                </p>
              )}
              <p className="mt-2 text-[13px] leading-snug text-fg-subtle">
                {projected !== null
                  ? `On pace for about ${formatMoney(projected)} by the end of ${month}.`
                  : 'Estimated from Anthropic’s public prices.'}
              </p>
            </div>
            {budget > 0 && (
              <div className="flex shrink-0 flex-col items-center gap-1.5">
                <BudgetRing value={ratio} stroke={status?.stroke}>
                  <span className="text-[17px] font-semibold text-fg">{Math.round(ratio * 100)}%</span>
                </BudgetRing>
                <span className="text-[12px] text-fg-subtle">of {formatMoney(budget)}</span>
              </div>
            )}
          </div>
          {status && budget > 0 && (
            <p
              className={cn(
                'mt-3 inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] leading-tight font-semibold',
                status.tone,
              )}
            >
              <status.icon size={14} strokeWidth={2.4} aria-hidden className="shrink-0" />
              {status.text(Math.max(0, budget - amount), Math.max(0, amount - budget))}
            </p>
          )}
        </div>
        <div className="relative border-t border-line px-5 py-4 sm:px-6 xl:border-t-0 xl:border-l xl:py-6">
          <BudgetInput budget={budget} />
        </div>
      </div>
    </div>
  );
}
