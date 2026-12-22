import { useEffect, useState } from 'react';
import { BookOpenText, Play, SearchX, Square, SquarePen, Trash2 } from 'lucide-react';
import type { Job } from '@/types';
import { Button, EmptyState, Skeleton, type MenuItem } from '@/components/ui';
import { useJob } from '@/db/hooks';
import { go, paths } from '@/app/paths';
import { useRuntime } from '@/stores/runtime';
import { useSettings } from '@/stores/settings';
import { confirmDialog, toast, useUI } from '@/stores/ui';
import { useNow, useOnline, usePrevious } from '@/lib/hooks';
import { cancelJob, deleteJobs, markJobSeen, resumeJobs, resumeWithModel, retryJob } from './actions';
import { prefillFromRequest } from './lib/request';
import { estimateProgress, fallbackDetail, isActiveStatus, jobTiming, remainingMs } from './lib/progress';
import { MissionHero, MissionTopBar } from './mission/MissionHeader';
import { AgentsSection } from './mission/AgentCards';
import { AgentSheet } from './mission/AgentSheet';
import { BriefCard, DraftPreview, EventLog, PlanCard, SourcesPanel } from './mission/Panels';
import { CancelledPanel, DonePanel, ErrorPanel, InterruptedPanel } from './mission/Outcome';

const back = () => {
  if (history.length > 1) history.back();
  else go(paths.activity);
};

/** Live view of one research run: plan, agents, searches, sources, streaming draft. */
export function MissionControlPage({ jobId }: { jobId: string }) {
  const job = useJob(jobId);
  if (job === undefined) return <MissionSkeleton />;
  if (job === null) {
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-[560px] items-center px-6 pt-safe">
        <EmptyState
          icon={SearchX}
          title="This research run isn’t here"
          description="It may have been removed. Your documents are not affected."
          action={
            <Button variant="primary" onClick={() => go(paths.activity, { replace: true })}>
              See all activity
            </Button>
          }
        />
      </div>
    );
  }
  return <Mission job={job} />;
}

function MissionSkeleton() {
  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-safe sm:px-6 lg:px-10" aria-busy="true" aria-label="Loading">
      <div className="h-14" />
      <div className="card flex flex-col gap-4 p-6">
        <div className="flex items-center gap-4">
          <Skeleton className="size-16 rounded-[17px]" />
          <div className="flex flex-1 flex-col gap-2.5">
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-8 w-3/4" />
          </div>
        </div>
        <Skeleton className="h-16 w-full rounded-[14px]" />
        <Skeleton className="h-2 w-full rounded-full" />
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-44 rounded-[22px]" />
        ))}
      </div>
    </div>
  );
}

function Mission({ job }: { job: Job }) {
  const live = isActiveStatus(job.status);
  const now = useNow(live ? 1000 : 60_000);
  const timing = jobTiming(job, now);
  const liveDetail = useRuntime((s) => s.jobs[job.id]?.detail ?? '');
  // Bucketed so the page re-renders a few times a second at most while the draft streams.
  const draftChars = useRuntime((s) => Math.floor((s.jobs[job.id]?.draft.length ?? 0) / 300) * 300);
  const showThinking = useSettings((s) => s.showThinking);
  const offline = !useOnline() && live;
  const [agentId, setAgentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prevStatus = usePrevious(job.status);
  const [celebrate, setCelebrate] = useState(() => job.status === 'done' && !job.seen);

  const progress = estimateProgress(job, draftChars || undefined);
  // While the agents work, the numbers next to it say the same: both come from the saved run.
  const detail = (live && job.status !== 'researching' && liveDetail) || fallbackDetail(job);
  const remaining = live ? remainingMs(timing.elapsed, progress) : undefined;
  const writingOrLater = job.status === 'writing' || job.status === 'reviewing' || job.status === 'finalizing';
  const hasDraft = !!job.draft || draftChars > 0;

  useEffect(() => {
    if (prevStatus && isActiveStatus(prevStatus) && job.status === 'done') setCelebrate(true);
  }, [prevStatus, job.status]);

  useEffect(() => {
    if ((job.status === 'done' || job.status === 'error') && !job.seen) void markJobSeen(job.id);
  }, [job.id, job.status, job.seen]);

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const openDoc = () => job.docId && go(paths.doc(job.docId));
  const resume = () => run(() => resumeJobs([job.id]));
  const startOver = () =>
    run(async () => {
      const id = await retryJob(job.id);
      if (id) go(paths.job(id));
    });
  const editAndRun = () => {
    useUI.getState().setComposerPrefill(prefillFromRequest(job.request));
    go(paths.newResearch);
  };
  const stop = async () => {
    const ok = await confirmDialog({
      title: 'Stop this research?',
      message: 'The agents stop where they are and nothing is filed. You can run it again later.',
      confirmLabel: 'Stop research',
      cancelLabel: 'Keep going',
      danger: true,
    });
    if (ok) await run(() => cancelJob(job.id));
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Delete this record?',
      message: live ? 'The research stops and its record is removed. Documents are never deleted.' : 'Only the record of this run is removed. Your documents are not affected.',
      confirmLabel: 'Delete record',
      danger: true,
    });
    if (!ok) return;
    if (live) await cancelJob(job.id);
    if (await deleteJobs([job.id])) {
      toast({ title: 'Record deleted' });
      go(paths.activity, { replace: true });
    }
  };

  const menu: MenuItem[] = [
    { label: 'Edit and run again', icon: SquarePen, onSelect: editAndRun },
    ...(live ? [{ label: 'Stop research', icon: Square, onSelect: () => void stop() }] : []),
    { type: 'separator' as const },
    { label: 'Delete record', icon: Trash2, danger: true, onSelect: () => void remove() },
  ];

  const action = live ? (
    <Button variant="secondary" size="sm" icon={Square} onClick={() => void stop()} loading={busy}>
      Stop
    </Button>
  ) : job.status === 'done' && job.docId ? (
    <span className="hidden sm:contents">
      <Button variant="soft" size="sm" icon={BookOpenText} onClick={openDoc}>
        Open
      </Button>
    </span>
  ) : job.status === 'interrupted' || job.status === 'error' ? (
    <span className="hidden sm:contents">
      <Button variant="soft" size="sm" icon={Play} onClick={resume} loading={busy}>
        {job.status === 'error' ? 'Try again' : 'Resume'}
      </Button>
    </span>
  ) : null;

  return (
    <div className="min-h-dvh">
      <MissionTopBar job={job} onBack={back} action={action} menu={menu} />
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 pt-1 pb-tabbar sm:px-6 lg:px-8">
        <MissionHero job={job} timing={timing} progress={progress} detail={detail} remaining={remaining} offline={offline} />

        {job.status === 'done' && <DonePanel job={job} elapsed={timing.elapsed} celebrate={celebrate} onOpen={openDoc} />}
        {job.status === 'error' && (
          <ErrorPanel
            job={job}
            onRetry={resume}
            onStartOver={startOver}
            onSettings={() => go(paths.settings('account'))}
            onEdit={editAndRun}
            onUseModel={(id) => void run(() => resumeWithModel(job, id))}
          />
        )}
        {job.status === 'interrupted' && <InterruptedPanel onResume={resume} onStartOver={startOver} />}
        {job.status === 'cancelled' && <CancelledPanel deepen={job.kind === 'deepen'} onRunAgain={startOver} onEdit={editAndRun} />}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_368px]">
          <div className="flex min-w-0 flex-col gap-6">
            {(writingOrLater || (live && hasDraft)) && <DraftPreview job={job} active={job.status === 'writing'} showThinking={showThinking} />}
            <PlanCard job={job} live={live} showThinking={showThinking} />
            <AgentsSection job={job} jobLive={live} offline={offline} showThinking={showThinking} onOpen={setAgentId} />
          </div>
          <aside className="flex min-w-0 flex-col gap-6" aria-label="Sources and details">
            <SourcesPanel sources={job.sources} live={live} />
            <BriefCard job={job} onEdit={editAndRun} />
            <EventLog log={job.log} start={timing.start} />
          </aside>
        </div>
      </div>
      <AgentSheet job={job} agentId={agentId} jobLive={live} onClose={() => setAgentId(null)} />
    </div>
  );
}
