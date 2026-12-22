import type { ReactNode } from 'react';
import { Page, Skeleton } from '@/components/ui';
import { InterruptedJobsBanner } from '@/features/research/InterruptedJobsBanner';
import { useMediaQuery } from '@/lib/hooks';
import { PlanCard } from '@/hosted/PlanCard';
import { SyncNotice } from '@/hosted/SyncCard';
import { useConnected } from '@/stores/connection';
import { TIDY_THRESHOLD } from './logic';
import { useHomeData } from './useHomeData';
import { InProgress, RecentRuns } from './sections/Activity';
import { ConnectCard, TidyUpCard } from './sections/Callouts';
import { ContinueReading, DocRail, RecentDocuments } from './sections/Documents';
import { Hero, TopBar } from './sections/Hero';
import { LibraryOverview } from './sections/LibraryOverview';
import { SafetyCard } from './sections/Safety';
import { Stats } from './sections/Stats';
import { WelcomeMain, WelcomeSide } from './sections/Welcome';
import { HOSTED } from '@/lib/hosted';

/**
 * The home screen: greeting and research box, then what's live, what to read next and
 * the library at a glance. Desktop adds a side column for activity and numbers.
 */
export function HomePage() {
  const data = useHomeData();
  const connected = useConnected();
  const wide = useMediaQuery('(min-width: 1280px)');
  const { derived } = data;

  let body: ReactNode;
  if (!derived) {
    body = <HomeSkeleton />;
  } else if (data.docCount === 0) {
    body = (
      <Columns
        main={
          <>
            <InProgress jobs={data.running} step={4} />
            <WelcomeMain step={4} />
          </>
        }
        side={<WelcomeSide step={9} />}
      />
    );
  } else {
    const { sections, unfiled, stats, folders, pathOf } = derived;
    const tidy = unfiled.length >= TIDY_THRESHOLD ? <TidyUpCard unfiled={unfiled} step={wide ? 6 : 5} /> : null;
    const stat = <Stats stats={stats} runs={data.runs} running={data.running.length} folders={data.folderCount} spend={data.spend} budget={data.budget} step={wide ? 5 : 11} />;
    body = (
      <Columns
        main={
          <>
            {!wide && <InProgress jobs={data.running} step={4} />}
            <ContinueReading docs={sections.continueReading} step={4} />
            {!wide && tidy}
            <DocRail kind="pinned" docs={sections.pinned} pathOf={pathOf} step={6} />
            <DocRail kind="favourites" docs={sections.favourites} pathOf={pathOf} step={7} />
            <RecentDocuments docs={sections.recent} pathOf={pathOf} small={sections.small} step={8} />
            <LibraryOverview folders={folders} unfiled={unfiled.length} step={9} />
          </>
        }
        side={
          wide ? (
            <>
              <InProgress jobs={data.running} step={4} stacked />
              {stat}
              {tidy}
              <RecentRuns jobs={data.recentRuns} step={7} />
            </>
          ) : (
            stat
          )
        }
      />
    );
  }

  return (
    <Page width="default">
      <TopBar />
      <Hero active={data.active} unseen={data.unseen} />
      <div className="mt-6 space-y-3 empty:hidden sm:mt-8">
        {!connected && (HOSTED ? <PlanCard /> : <ConnectCard step={3} />)}
        <InterruptedJobsBanner />
        {HOSTED ? <SyncNotice /> : <SafetyCard docs={derived?.own ?? 0} step={3} />}
      </div>
      {body}
    </Page>
  );
}

function Columns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="mt-8 grid gap-9 sm:mt-10 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-10">
      <div className="@container min-w-0 space-y-9">{main}</div>
      <aside aria-label="Activity and numbers" className="min-w-0 space-y-9">
        {side}
      </aside>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="mt-10 space-y-4" aria-busy="true" aria-label="Loading your library">
      <Skeleton className="h-5 w-40 rounded-lg" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-[74px] rounded-[18px]" />
        <Skeleton className="h-[74px] rounded-[18px]" />
      </div>
    </div>
  );
}
