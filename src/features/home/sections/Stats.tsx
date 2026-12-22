import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { BookMarked, FileText, Folder, Gauge, Telescope, type LucideIcon } from 'lucide-react';
import { paths } from '@/app/paths';
import { cn, compactNumber } from '@/lib/utils';
import { budgetLevel, type LibraryStats } from '../logic';
import { Section } from '../ui';
import { HOSTED } from '@/lib/hosted';

interface StatsProps {
  stats: LibraryStats;
  runs: number | undefined;
  running: number;
  folders: number;
  spend: number | undefined;
  budget: number;
  step: number;
  className?: string;
}

/** Four tiles: label, one number, one line of context. */
export function Stats({ stats, runs, running, folders, spend, budget, step, className }: StatsProps) {
  return (
    <Section title="At a glance" icon={Gauge} step={step} className={className}>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-2">
        <Tile
          icon={FileText}
          label="Documents"
          value={compactNumber(stats.documents)}
          href={paths.library()}
          note={stats.addedThisWeek ? <span className="text-success">+{stats.addedThisWeek} this week</span> : 'Nothing new this week'}
        />
        <Tile icon={BookMarked} label="Sources collected" value={compactNumber(stats.sources)} note="Cited in documents" />
        <Tile
          icon={Telescope}
          label="Research runs"
          value={runs === undefined ? '–' : compactNumber(runs)}
          href={paths.activity}
          note={running ? <span className="text-accent-ink">{running} running now</span> : runs ? 'None running' : 'None yet'}
        />
        {HOSTED ? <Tile icon={Folder} label="Folders" value={compactNumber(folders)} note={folders ? 'In your library' : 'None yet'} /> : <SpendTile spend={spend} budget={budget} />}
      </div>
    </Section>
  );
}

function Tile({ icon: Icon, label, value, note, href, children }: { icon: LucideIcon; label: string; value: string; note?: ReactNode; href?: string; children?: ReactNode }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-fg-subtle">
        <Icon size={14} strokeWidth={2} aria-hidden />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-2 text-[26px] leading-none font-semibold tracking-[-0.02em] text-fg tabular">{value}</div>
      {note && <div className="mt-2 truncate text-[12px] text-fg-subtle">{note}</div>}
      {children}
    </>
  );
  const tile = 'block min-w-0 rounded-[18px] border border-line bg-surface p-3.5 shadow-card';
  return href ? (
    <Link href={href} className={cn(tile, 'transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-line-strong')}>
      {body}
    </Link>
  ) : (
    <div className={tile}>{body}</div>
  );
}

const FILL = { none: 'bg-accent', ok: 'bg-accent', warn: 'bg-warning', over: 'bg-danger' } as const;

/** Money for the tiles: cents below $1,000 ("$14.80"), whole budgets without them ("$20"). */
const money = (n: number) => (n >= 1000 ? `$${Math.round(n).toLocaleString('en-GB')}` : Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const spent = (n: number) => (n >= 1000 ? money(n) : `$${n.toFixed(2)}`);

function SpendTile({ spend, budget }: { spend: number | undefined; budget: number }) {
  const value = spend ?? 0;
  const level = budgetLevel(value, budget);
  const share = budget > 0 ? Math.min(1, value / budget) : 0;
  return (
    <Tile
      icon={Gauge}
      label="This month"
      value={spend === undefined ? '–' : spent(value)}
      href={paths.settings('usage')}
      note={
        level === 'none' ? (
          'No budget set'
        ) : (
          <span className={cn(level === 'over' && 'text-danger', level === 'warn' && 'text-warning')}>
            {level === 'over' ? `Over the ${money(budget)} budget` : `of ${money(budget)} budget`}
          </span>
        )
      }
    >
      {level !== 'none' && (
        <div
          role="meter"
          aria-label="Budget used"
          aria-valuemin={0}
          aria-valuemax={budget}
          aria-valuenow={Math.min(value, budget)}
          aria-valuetext={`${spent(value)} of ${money(budget)}`}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3"
        >
          <div className={cn('h-full rounded-full transition-[width] duration-500', FILL[level])} style={{ width: `${Math.max(share * 100, 3)}%` }} />
        </div>
      )}
    </Tile>
  );
}
