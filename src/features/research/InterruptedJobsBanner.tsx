import { useState } from 'react';
import { CirclePause, Play } from 'lucide-react';
import type { ID } from '@/types';
import { Button } from '@/components/ui';
import { useActiveJobs } from '@/db/hooks';
import { cn } from '@/lib/utils';
import { resumeJobs } from './actions';

const KEY = 'urnd-dismissed-interrupted';

function readDismissed(): ID[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is ID => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeDismissed(ids: ID[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids.slice(-50)));
  } catch {
    /* storage full or blocked: the banner just comes back next time */
  }
}

/** "2 research runs were paused when the app closed — Resume all" (nothing when none). */
export function InterruptedJobsBanner({ className }: { className?: string }) {
  const jobs = useActiveJobs();
  const [dismissed, setDismissed] = useState(readDismissed);
  const [busy, setBusy] = useState(false);
  const paused = (jobs ?? []).filter((j) => j.status === 'interrupted' && !dismissed.includes(j.id));
  if (!paused.length) return null;

  const n = paused.length;
  const resumeAll = async () => {
    setBusy(true);
    await resumeJobs(paused.map((j) => j.id));
    setBusy(false);
  };
  const dismiss = () => {
    const next = [...dismissed, ...paused.map((j) => j.id)];
    writeDismissed(next);
    setDismissed(next);
  };

  return (
    <div
      role="status"
      className={cn('flex animate-fade-up flex-col gap-3 rounded-[20px] border border-warning/30 bg-warning-soft/40 p-4 sm:flex-row sm:items-center', className)}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-warning/15 text-warning" aria-hidden>
          <CirclePause size={18} />
        </span>
        <div className="min-w-0">
          <p className="text-[14.5px] leading-snug font-semibold text-fg">
            {n === 1 ? <>“{paused[0].title}” was paused when the app closed</> : `${n} research runs were paused when the app closed`}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-fg-muted">Finished work is saved. Resume to pick up where {n === 1 ? 'it' : 'they'} stopped.</p>
        </div>
      </div>
      <div className="flex shrink-0 justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={dismiss}>
          Dismiss
        </Button>
        <Button variant="primary" size="sm" icon={Play} loading={busy} onClick={() => void resumeAll()}>
          {n === 1 ? 'Resume' : 'Resume all'}
        </Button>
      </div>
    </div>
  );
}
