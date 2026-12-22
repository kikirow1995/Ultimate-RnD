/** Section navigation: a rail on desktop, an iOS-style grouped list on phones. */
import { Fragment } from 'react';
import { Link } from 'wouter';
import { ChevronRight } from 'lucide-react';
import { Logo } from '@/components/Brand';
import { Badge } from '@/components/ui';
import { paths, type SettingsSection } from '@/app/paths';
import { useMonthSpend } from '@/ai/usage';
import { useInstallState } from '@/pwa/install';
import { PLAN_COPY } from '@/hosted/PlanCard';
import { planUsable, usePlan } from '@/hosted/plan';
import { useApiKey } from '@/stores/apiKey';
import { useSettings, type ThemeMode } from '@/stores/settings';
import { cn } from '@/lib/utils';
import { modelsSummary } from './research/team';
import { PHONE_GROUPS, SECTIONS, findSection, type SectionMeta } from './sections';
import { IconTile } from './ui';
import { APP_VERSION } from './version';
import { formatMoney } from './format';
import { HOSTED } from '@/lib/hosted';

const THEME_LABEL: Record<ThemeMode, string> = { dark: 'Dark', light: 'Light', system: 'System' };

/** Sections that start a new visual group in the desktop rail. */
const RAIL_BREAKS = new Set<SettingsSection>(HOSTED ? ['research', 'data'] : ['research', 'usage', 'install']);

export function SettingsRail({ active }: { active: SettingsSection }) {
  return (
    <nav aria-label="Settings sections" className="sticky top-[calc(var(--safe-top)+72px)] flex flex-col gap-0.5">
      {SECTIONS.map((s) => {
        const current = s.id === active;
        return (
          <Fragment key={s.id}>
            {RAIL_BREAKS.has(s.id) && <div className="mx-2.5 my-2 h-px bg-line" aria-hidden />}
            <Link
              href={paths.settings(s.id)}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'group flex h-10 items-center gap-3 rounded-xl px-2 text-[14px] font-medium transition-colors',
                current ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--line)]' : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
              )}
            >
              <IconTile icon={s.icon} tint={s.tint} size={26} />
              <span className="truncate">{s.label}</span>
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}

function useSectionDetails(): Partial<Record<SettingsSection, string>> {
  const theme = useSettings((s) => s.theme);
  const defaults = useSettings((s) => s.defaults);
  const month = useMonthSpend();
  const { installed } = useInstallState();
  return {
    research: `${defaults.agents} × ${modelsSummary(defaults)}`,
    appearance: THEME_LABEL[theme],
    usage: month === undefined ? undefined : `${formatMoney(month)} this month`,
    install: installed ? 'Installed' : undefined,
  };
}

/** Inside Claude: the viewer's plan instead of a key. */
function PlanRow() {
  const status = usePlan((s) => s.status);
  const usable = planUsable(status);
  return (
    <Link href={paths.settings('account')} className="card flex items-center gap-4 p-4 transition-colors active:bg-surface-2">
      <Logo size={52} />
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold tracking-tight text-fg">Your Claude plan</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[13.5px] text-fg-subtle">
          <span className={cn('size-1.5 shrink-0 rounded-full', usable ? 'bg-success' : 'bg-warning')} aria-hidden />
          <span className="truncate">{usable ? 'Research uses your own plan' : PLAN_COPY[status].title}</span>
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-fg-faint" aria-hidden />
    </Link>
  );
}

function AccountCard() {
  const key = useApiKey();
  const models = useSettings((s) => s.liveModels.length);
  return (
    <Link href={paths.settings('account')} className="card flex items-center gap-4 p-4 transition-colors active:bg-surface-2">
      <Logo size={52} />
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold tracking-tight text-fg">Claude account</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[13.5px] text-fg-subtle">
          {key ? (
            <>
              <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
              <span className="truncate">Connected{models ? ` · ${models} models` : ''}</span>
            </>
          ) : (
            <span className="truncate">Add your API key to start researching</span>
          )}
        </span>
      </span>
      {!key && <Badge tone="accent">Connect</Badge>}
      <ChevronRight size={18} className="shrink-0 text-fg-faint" aria-hidden />
    </Link>
  );
}

function ListRow({ section, detail }: { section: SectionMeta; detail?: string }) {
  return (
    <Link
      href={paths.settings(section.id)}
      className={cn(
        'relative flex min-h-[52px] items-center gap-3 pr-3 pl-3.5 transition-colors active:bg-surface-2',
        'not-first:before:absolute not-first:before:top-0 not-first:before:right-0 not-first:before:left-[56px] not-first:before:h-px not-first:before:bg-line',
      )}
    >
      <IconTile icon={section.icon} tint={section.tint} />
      <span className="shrink-0 text-[15px] font-medium text-fg">{section.label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[13.5px] text-fg-subtle">{detail}</span>
      <ChevronRight size={18} className="shrink-0 text-fg-faint" aria-hidden />
    </Link>
  );
}

export function SettingsList() {
  const details = useSectionDetails();
  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-6">
      {HOSTED ? <PlanRow /> : <AccountCard />}
      {PHONE_GROUPS.map((group) => (
        <div key={group.join()} className="card overflow-hidden">
          {group.map((id) => {
            const section = findSection(id);
            return section ? <ListRow key={id} section={section} detail={details[id]} /> : null;
          })}
        </div>
      ))}
      <p className="pt-2 text-center text-[12px] text-fg-subtle">
        Ultimate R&amp;D {APP_VERSION} · {HOSTED ? 'Private to your Claude account' : 'Everything stays on this device'}
      </p>
    </nav>
  );
}
