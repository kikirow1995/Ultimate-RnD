import { Link, useLocation } from 'wouter';
import { Activity, House, LibraryBig, Sparkles, Settings2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useActiveJobs } from '@/db/hooks';
import { haptic } from '@/pwa/system';
import { paths } from './paths';
import { isActivePath, type NavKey } from './nav';

function Tab({
  href,
  icon: Icon,
  label,
  navKey,
  badge,
  badgeLabel,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  navKey: NavKey;
  badge?: number;
  /** What the badge counts, for screen readers ("2 running"). */
  badgeLabel?: string;
}) {
  const [location] = useLocation();
  const active = isActivePath(navKey, location);
  return (
    <Link
      href={href}
      onClick={() => haptic(6)}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex flex-1 flex-col items-center justify-center gap-[3px] pt-1 text-[10.5px] font-medium tracking-[0.01em] transition-colors',
        active ? 'text-fg' : 'text-fg-subtle active:text-fg-muted',
      )}
    >
      <span className="relative">
        <Icon size={23} strokeWidth={active ? 2.25 : 1.8} className={cn(active && 'text-accent-ink')} />
        {!!badge && (
          <span
            className="absolute -top-1.5 -right-2.5 grid h-[17px] min-w-[17px] place-items-center rounded-full border-2 border-bg bg-accent px-1 text-[10px] leading-none font-bold text-on-accent tabular"
            aria-hidden
          >
            {badge}
          </span>
        )}
      </span>
      <span>{label}</span>
      {!!badge && <span className="sr-only">, {badgeLabel ?? badge}</span>}
    </Link>
  );
}

/** Phone / tablet bottom navigation (<1024px). The centre button starts new research. */
export function TabBar() {
  const activeJobs = useActiveJobs();
  const running = activeJobs?.filter((j) => j.status !== 'interrupted').length ?? 0;
  return (
    <nav className="glass hairline-t fixed inset-x-0 bottom-0 z-40 pb-safe lg:hidden" aria-label="Main navigation">
      <div className="mx-auto flex h-[var(--tabbar-h)] max-w-xl items-stretch px-1">
        <Tab href={paths.home} icon={House} label="Home" navKey="home" />
        <Tab href={paths.library()} icon={LibraryBig} label="Library" navKey="library" />
        <div className="flex flex-1 items-center justify-center">
          <Link
            href={paths.newResearch}
            onClick={() => haptic(10)}
            aria-label="New research"
            className="bg-accent-gradient grid size-[50px] -translate-y-1.5 place-items-center rounded-[18px] text-on-accent shadow-glow transition-transform active:scale-95"
          >
            <Sparkles size={24} strokeWidth={2.1} aria-hidden />
          </Link>
        </div>
        <Tab href={paths.activity} icon={Activity} label="Activity" navKey="activity" badge={running} badgeLabel={`${running} running`} />
        <Tab href={paths.settings()} icon={Settings2} label="Settings" navKey="settings" />
      </div>
    </nav>
  );
}
