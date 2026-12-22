/**
 * Settings. Desktop: a two-pane layout with the section rail on the left. Phones: a grouped
 * list of sections; each opens /settings/:section with a back button.
 */
import { lazy, Suspense, useEffect, useRef, type ComponentType } from 'react';
import { Redirect } from 'wouter';
import { Page, PageHeader, Skeleton } from '@/components/ui';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { paths, type SettingsSection } from '@/app/paths';
import { useIsDesktop } from '@/lib/hooks';
import { cn, focusInDialog } from '@/lib/utils';
import { PlanAccount } from '@/hosted/PlanAccount';
import { AboutSection } from './about/AboutSection';
import { AccountSection } from './account/AccountSection';
import { AppearanceSection } from './appearance/AppearanceSection';
import { InstallSection } from './install/InstallSection';
import { ResearchSection } from './research/ResearchSection';
import { SettingsList, SettingsRail } from './SettingsNav';
import { SECTIONS, findSection, type SectionMeta } from './sections';
import { SectionLevel } from './ui';
import { HOSTED } from '@/lib/hosted';

// Charts (ECharts) and backup tools load only when their section is opened.
const UsageSection = lazy(() => import('./usage/UsageSection').then((m) => ({ default: m.UsageSection })));
const DataSettings = lazy(() => import('./data/DataSettings').then((m) => ({ default: m.DataSettings })));

const BODIES: Record<SettingsSection, ComponentType> = {
  account: HOSTED ? PlanAccount : AccountSection,
  research: ResearchSection,
  appearance: AppearanceSection,
  usage: UsageSection,
  data: DataSettings,
  install: InstallSection,
  about: AboutSection,
};

function SectionFallback() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-36 rounded-[20px]" />
      <Skeleton className="h-56 rounded-[20px]" />
    </div>
  );
}

function SectionBody({ id }: { id: SettingsSection }) {
  const Body = BODIES[id];
  return (
    <ErrorBoundary>
      <Suspense fallback={<SectionFallback />}>
        <div className="animate-fade-up">
          <Body />
        </div>
      </Suspense>
    </ErrorBoundary>
  );
}

function DesktopSettings({ meta, focusHeading }: { meta: SectionMeta; focusHeading: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Moving between sections re-renders the page: put keyboard and screen-reader focus on the new section.
    if (focusHeading && !focusInDialog()) heading.current?.focus({ preventScroll: true });
  }, [focusHeading]);

  return (
    <Page>
      <PageHeader title="Settings" />
      <div className="mt-8 grid grid-cols-[224px_minmax(0,1fr)] items-start gap-10 xl:gap-14">
        <SettingsRail active={meta.id} />
        <div className={cn('min-w-0', meta.id !== 'usage' && 'max-w-[760px]')}>
          <header className="mb-7">
            <h2 ref={heading} tabIndex={-1} className="font-display text-[30px] leading-tight font-medium tracking-[-0.015em] text-fg outline-none">
              {meta.label}
            </h2>
            <p className="mt-1.5 text-[14.5px] text-fg-muted">{meta.description}</p>
          </header>
          <SectionBody id={meta.id} />
        </div>
      </div>
    </Page>
  );
}

export function SettingsPage({ section }: { section?: SettingsSection }) {
  const isDesktop = useIsDesktop();
  const meta = findSection(section);

  if (section && !meta) return <Redirect to={paths.settings()} replace />;

  if (isDesktop) return <DesktopSettings meta={meta ?? SECTIONS[0]} focusHeading={!!meta} />;

  if (!meta) {
    return (
      <Page width="reading">
        <PageHeader title="Settings" />
        <div className="mt-6">
          <SettingsList />
        </div>
      </Page>
    );
  }

  return (
    <Page width="reading">
      <PageHeader title={meta.label} subtitle={meta.description} back={paths.settings()} />
      <div className="mt-7">
        {/* The section's name is this page's h1, so its own headings start at h2. */}
        <SectionLevel.Provider value={2}>
          <SectionBody id={meta.id} />
        </SectionLevel.Provider>
      </div>
    </Page>
  );
}
