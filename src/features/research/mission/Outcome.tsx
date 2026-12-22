import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { motion, useReducedMotionConfig } from 'motion/react';
import { BookOpenText, Brain, CirclePause, Coins, FileText, FolderOpen, Globe, KeyRound, Play, RotateCcw, SquarePen, Timer, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Job } from '@/types';
import { Button } from '@/components/ui';
import { useDoc, useFolderPath } from '@/db/hooks';
import { paths } from '@/app/paths';
import { useModelInfo } from '@/lib/modelsLive';
import { isUpdate } from '@/lib/updating';
import { HOSTED } from '@/lib/hosted';
import { cn, formatUsd } from '@/lib/utils';
import { approxWords, doneHeading } from '../lib/progress';
import { formatTook } from '../lib/estimate';
import { classifyJobError } from '../lib/errors';
import { modelInPhase } from '../lib/request';
import { ModelSheet } from '../pickers';

/* ───────────── Celebration ───────────── */

/** One soft burst of particles. Nothing at all with reduced motion. */
export function Celebration() {
  const reduce = useReducedMotionConfig();
  const particles = useMemo(() => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    return Array.from({ length: 22 }, (_, i) => {
      const angle = (i / 22) * Math.PI * 2 + rand() * 0.4;
      const dist = 70 + rand() * 80;
      return {
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist * 0.8,
        size: 4 + rand() * 6,
        color: ['var(--accent)', 'var(--accent-2)', 'var(--success)', 'var(--warning)'][i % 4],
        delay: rand() * 0.12,
        round: i % 3 !== 0,
      };
    });
  }, []);
  if (reduce) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute top-[64px] left-1/2 z-0 size-0">
      <motion.span
        className="absolute -top-16 -left-16 size-32 rounded-full border-2 border-accent/50"
        initial={{ scale: 0.3, opacity: 0.9 }}
        animate={{ scale: 2.4, opacity: 0 }}
        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
      />
      {particles.map((p, i) => (
        <motion.span
          key={i}
          className={cn('absolute', p.round ? 'rounded-full' : 'rounded-[2px]')}
          style={{ width: p.size, height: p.size, background: p.color, marginLeft: -p.size / 2, marginTop: -p.size / 2 }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
          animate={{ x: p.x, y: p.y + 30, opacity: 0, scale: 1, rotate: p.round ? 0 : 160 }}
          transition={{ duration: 1.25, delay: p.delay, ease: [0.16, 1, 0.3, 1] }}
        />
      ))}
    </div>
  );
}

/* ───────────── Shared shell ───────────── */

function Panel({ tone, icon: Icon, title, children, actions }: { tone: 'danger' | 'warning' | 'neutral'; icon: LucideIcon; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <section
      className={cn(
        'animate-fade-up rounded-[24px] border p-5 sm:p-6',
        tone === 'danger' && 'border-danger/30 bg-danger-soft/40',
        tone === 'warning' && 'border-warning/30 bg-warning-soft/40',
        tone === 'neutral' && 'border-line bg-surface',
      )}
      role={tone === 'danger' ? 'alert' : undefined}
    >
      <div className="flex items-start gap-3.5">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-[12px]',
            tone === 'danger' && 'bg-danger/15 text-danger',
            tone === 'warning' && 'bg-warning/15 text-warning',
            tone === 'neutral' && 'bg-surface-2 text-fg-muted',
          )}
          aria-hidden
        >
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold text-fg">{title}</h2>
          <div className="mt-1 text-[14px] leading-relaxed text-fg-muted">{children}</div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 sm:pl-[54px]">{actions}</div>
    </section>
  );
}

/* ───────────── Done ───────────── */

function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[14px] bg-surface-2/80 px-1 py-2.5 ring-1 ring-line sm:rounded-[16px] sm:px-3 sm:py-3">
      <dt className="flex items-center justify-center gap-1.5 text-[11px] leading-tight font-medium text-fg-subtle sm:text-[11.5px]">
        <Icon size={13} className="max-sm:hidden" aria-hidden />
        {label}
      </dt>
      <dd className="mt-0.5 truncate text-[15px] font-semibold text-fg tabular sm:text-[18px]">{value}</dd>
    </div>
  );
}

export function DonePanel({ job, elapsed, celebrate, onOpen }: { job: Job; elapsed: number; celebrate: boolean; onOpen: () => void }) {
  const doc = useDoc(job.docId);
  const path = useFolderPath(doc ? doc.folderId : undefined);
  const missing = doc === null || !!doc?.deletedAt;
  // A follow-up whose document was deleted (or, for an update, edited) meanwhile is filed as a document of its own.
  const separate = job.kind === 'deepen' && job.docId !== job.request.append?.docId;
  const deepen = job.kind === 'deepen' && !separate;
  const update = deepen && isUpdate(job);
  const words = deepen && job.added ? job.added.words : (doc?.wordCount ?? approxWords(job.draft?.length ?? 0));
  return (
    <section className="relative isolate animate-fade-up overflow-hidden rounded-[28px] border border-success/25 bg-surface px-5 pt-7 pb-6 text-center shadow-card sm:px-8">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-48 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklab,var(--success)_16%,transparent),transparent)]" />
      {celebrate && <Celebration />}
      {/* On a phone the cover right above says it already, and "Open document" should be on the first screen. */}
      <span className="relative z-10 mx-auto mb-4 grid size-16 place-items-center rounded-[20px] bg-surface-2 text-[34px] shadow-card ring-1 ring-line max-sm:hidden" aria-hidden>
        {job.emoji ?? '📄'}
      </span>
      <h2 className="font-display text-[28px] leading-tight font-medium tracking-[-0.02em] text-fg sm:text-[32px]">
        {separate ? 'Your document is ready' : doneHeading(job)}
      </h2>
      {missing ? (
        <p className="mt-1.5 text-[14px] text-fg-muted">The document has since been deleted. Look in the Bin if you want it back.</p>
      ) : (
        <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-1.5 text-[14px] text-fg-muted">
          <FolderOpen size={15} className="text-fg-subtle" aria-hidden />
          {deepen ? (doc ? `${update ? '' : 'Added to '}“${doc.title}” in` : 'Added in') : 'Filed in'}
          {doc && path ? (
            <Link href={paths.library(doc.folderId)} className="font-semibold text-fg underline-offset-4 hover:underline">
              {path.length ? path.map((f) => f.name).join(' › ') : 'Library'}
            </Link>
          ) : (
            <span className="text-fg-subtle">…</span>
          )}
        </p>
      )}
      {(update || separate) && !missing && (
        <p className="mx-auto mt-1.5 max-w-[460px] text-[13px] leading-snug text-pretty text-fg-subtle">
          {update
            ? 'The version before it is kept under Versions.'
            : 'The document it was for was edited or deleted while this ran, so this is a document of its own.'}
        </p>
      )}
      <dl className={cn('mx-auto mt-5 grid gap-1.5 sm:gap-2', HOSTED ? 'max-w-[440px] grid-cols-3' : 'max-w-[560px] grid-cols-4')}>
        <Stat icon={Globe} label={deepen && job.added ? 'New sources' : 'Sources'} value={deepen && job.added ? job.added.sources : job.sources.length} />
        <Stat icon={FileText} label={deepen && !update && job.added ? 'New words' : 'Words'} value={words ? words.toLocaleString('en-GB') : '—'} />
        <Stat icon={Timer} label="Took" value={formatTook(elapsed)} />
        {!HOSTED && <Stat icon={Coins} label="Cost" value={formatUsd(job.usage.costUsd)} />}
      </dl>
      {!missing && (
        <Button variant="primary" size="lg" icon={BookOpenText} onClick={onOpen} className="mt-5 w-full sm:mt-6 sm:w-auto sm:min-w-[260px]" disabled={!job.docId}>
          Open document
        </Button>
      )}
    </section>
  );
}

/* ───────────── Failed, paused, stopped ───────────── */

/** Why the run failed, with what is most likely to fix it offered first. */
export function ErrorPanel({
  job,
  onRetry,
  onStartOver,
  onSettings,
  onEdit,
  onUseModel,
}: {
  job: Job;
  onRetry: () => void;
  onStartOver: () => void;
  onSettings: () => void;
  onEdit: () => void;
  onUseModel: (modelId: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const { kind, title, hint, needsSettings, fix } = classifyJobError(job.error);
  const kept = job.agents.some((a) => a.status === 'done');
  const stoppedOn = useModelInfo(modelInPhase(job));
  const settings = (
    <Button key="settings" variant={fix === 'settings' ? 'primary' : 'secondary'} icon={KeyRound} onClick={onSettings}>
      Open settings
    </Button>
  );
  const model = (
    <Button key="model" variant={fix === 'model' ? 'primary' : 'secondary'} icon={Brain} aria-haspopup="dialog" onClick={() => setPicking(true)}>
      Use another model
    </Button>
  );
  const edit = (
    <Button key="edit" variant="primary" icon={SquarePen} onClick={onEdit}>
      Edit and run again
    </Button>
  );
  const retry = (
    <Button key="retry" variant={fix === 'retry' ? 'primary' : fix === 'settings' ? 'secondary' : 'ghost'} icon={RotateCcw} onClick={onRetry}>
      Try again
    </Button>
  );
  const startOver = (
    <Button key="over" variant="ghost" onClick={onStartOver}>
      Start over
    </Button>
  );
  return (
    <Panel
      tone="danger"
      icon={TriangleAlert}
      title={title}
      actions={
        fix === 'settings'
          ? [settings, retry, startOver]
          : fix === 'model'
            ? [model, needsSettings && settings, retry]
            : fix === 'edit'
              ? [edit, kind === 'refusal' && model, retry]
              : [retry, startOver]
      }
    >
      {/* The stored message says what to do for every failure the app knows; the hint fills in for the rest. */}
      {job.error && <p>{job.error}</p>}
      {(!job.error || kind === 'other') && <p>{hint}</p>}
      {kept && (
        <p className="mt-2 text-[13px] text-fg-subtle">
          {fix === 'model' || kind === 'refusal' ? 'Trying again or using another model keeps' : 'Trying again keeps'} the work the agents already finished.
        </p>
      )}
      <ModelSheet
        open={picking}
        without={stoppedOn.id}
        title="Carry on with another model"
        description={`This run stopped on ${stoppedOn.name}.${kept ? ' It picks up from there, with the finished work kept.' : ''}`}
        onClose={() => setPicking(false)}
        onPick={(id) => {
          setPicking(false);
          onUseModel(id);
        }}
      />
    </Panel>
  );
}

export function InterruptedPanel({ onResume, onStartOver }: { onResume: () => void; onStartOver: () => void }) {
  return (
    <Panel
      tone="warning"
      icon={CirclePause}
      title="Paused when the app closed"
      actions={
        <>
          <Button variant="primary" icon={Play} onClick={onResume}>
            Resume
          </Button>
          <Button variant="ghost" onClick={onStartOver}>
            Start over
          </Button>
        </>
      }
    >
      Research runs inside the app, so closing it pauses the run. Everything the agents finished is saved, and resuming picks up from there.
    </Panel>
  );
}

export function CancelledPanel({ deepen, onRunAgain, onEdit }: { deepen: boolean; onRunAgain: () => void; onEdit: () => void }) {
  return (
    <Panel
      tone="neutral"
      icon={CirclePause}
      title="You stopped this research"
      actions={
        <>
          <Button variant="primary" icon={RotateCcw} onClick={onRunAgain}>
            Run it again
          </Button>
          <Button variant="secondary" icon={SquarePen} onClick={onEdit}>
            Edit and run again
          </Button>
        </>
      }
    >
      {deepen ? 'The document was left as it was.' : 'Nothing was filed.'} You can run the same request again, or change it first.
    </Panel>
  );
}
