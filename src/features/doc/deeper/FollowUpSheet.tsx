import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { LucideIcon } from 'lucide-react';
import { Bot, Brain, CalendarClock, Coins, Cpu, KeyRound, RefreshCw, SlidersHorizontal, Telescope } from 'lucide-react';
import { Button, Chip, Sheet, Textarea } from '@/components/ui';
import { describeError } from '@/ai/client';
import { startDeepen } from '@/ai/jobs';
import { rewriteBlocker } from '@/ai/research/existing';
import { paths } from '@/app/paths';
import type { TocItem } from '@/doc/toc';
import { prefillFromRequest } from '@/features/research/lib/request';
import { liveModelInfo } from '@/lib/modelsLive';
import { researchedAt } from '@/lib/updating';
import { formatDate } from '@/lib/utils';
import { requestNotificationPermission } from '@/pwa/system';
import { useApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import type { Doc } from '@/types';
import { buildDeepenRequest, buildUpdateRequest, teamSummary } from '../logic/deepen';
import { deeperSuggestions } from '../logic/suggestions';

function Pill({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[12.5px] text-fg-muted">
      <Icon size={13} aria-hidden />
      {children}
    </span>
  );
}

const COPY = {
  deeper: {
    icon: Telescope,
    title: 'Go deeper',
    description: 'A research team looks into a follow-up and adds new sections and sources to this document.',
    label: 'What should the team look into?',
    placeholder: 'For example: how do these findings apply to small businesses in Europe?',
    start: 'Start research',
  },
  update: {
    icon: RefreshCw,
    title: 'Bring up to date',
    description: 'A research team checks this document against current sources and rewrites what has changed. It says at the top what that was, and the version you have now is kept.',
    label: 'Anything to look at in particular?',
    placeholder: 'Optional. For example: prices, new models or changes in the law',
    start: 'Bring up to date',
  },
};

/** For documents an update can't rewrite. */
const ADDS_INSTEAD = {
  long: 'This document is too long to rewrite in one go, so what has changed is added at the end as new sections.',
  references: 'This document has its own list of references, so its text stays as it is and what has changed is added at the end as new sections.',
};

/**
 * A run on this document by a team with your default settings. "Go deeper" researches a
 * follow-up question and adds sections; "Bring up to date" has the document checked and
 * rewritten. "Customise" opens the full composer.
 */
export function FollowUpSheet({ mode, doc, toc, open, onClose }: { mode: 'deeper' | 'update'; doc: Doc; toc: TocItem[]; open: boolean; onClose: () => void }) {
  const copy = COPY[mode];
  const update = mode === 'update';
  const [, navigate] = useLocation();
  const hasKey = !!useApiKey();
  const defaults = useSettings((s) => s.defaults);
  const team = useMemo(() => teamSummary(defaults), [defaults]);
  const suggestions = useMemo(() => (update ? [] : deeperSuggestions(toc, doc.takeaways ?? [])), [update, toc, doc.takeaways]);
  const blocker = useMemo(() => (update && open ? rewriteBlocker(doc) : undefined), [update, open, doc]);
  const [question, setQuestion] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (open) setStarting(false);
  }, [open]);

  const request = () => {
    const { defaults: d } = getSettings();
    const model = liveModelInfo(d.models.research);
    return update ? buildUpdateRequest(doc, question, d, model, !blocker) : buildDeepenRequest(doc.id, question, d, model);
  };

  const ready = hasKey && (update || !!question.trim());
  const start = async () => {
    if (!ready || starting) return;
    setStarting(true);
    const settings = getSettings();
    // Ask while we still have the tap, so the "done" notification can be shown later.
    if (settings.notifyOnComplete) void requestNotificationPermission();
    try {
      const jobId = await startDeepen(doc.id, request());
      onClose();
      setQuestion('');
      navigate(paths.job(jobId));
    } catch (err) {
      const info = describeError(err);
      toast({ title: info.kind === 'unknown' ? 'Couldn’t start the research' : info.title, description: info.message, tone: 'danger' });
      setStarting(false);
    }
  };

  const customise = () => {
    useUI.getState().setComposerPrefill(update ? prefillFromRequest(request()) : { topic: question.trim() || doc.title, appendToDocId: doc.id });
    onClose();
    navigate(paths.newResearch);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={copy.title}
      description={blocker ? ADDS_INSTEAD[blocker] : copy.description}
      size="md"
      footer={
        <>
          <Button variant="ghost" icon={SlidersHorizontal} onClick={customise} className="mr-auto">
            Customise
          </Button>
          <Button variant="primary" icon={copy.icon} loading={starting} disabled={!ready} onClick={() => void start()}>
            {copy.start}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-1">
        {!hasKey && (
          <div className="flex items-start gap-3 rounded-[16px] border border-line bg-surface-2 p-3.5">
            <KeyRound size={18} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
            <p className="flex-1 text-[13.5px] leading-snug text-fg-muted">
              Connect your Claude account to run research.{' '}
              <Link href={paths.settings('account')} className="font-semibold text-accent-ink underline-offset-2 hover:underline">
                Open Settings
              </Link>
            </p>
          </div>
        )}
        {update && (
          <p className="flex items-center gap-2 text-[14px] text-fg-muted">
            <CalendarClock size={16} className="shrink-0 text-fg-subtle" aria-hidden />
            Last researched on {formatDate(researchedAt(doc))}
          </p>
        )}
        <div>
          <label htmlFor={`doc-${mode}-q`} className="text-[13px] font-medium text-fg-muted">
            {copy.label}
          </label>
          <Textarea
            id={`doc-${mode}-q`}
            data-autofocus
            rows={3}
            maxHeight={200}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start();
            }}
            placeholder={copy.placeholder}
            className="mt-1.5 min-h-[92px] text-base sm:text-[14.5px]"
          />
        </div>
        {suggestions.length > 0 && (
          <div>
            <p className="mb-2 text-[12px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">Ideas</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Chip key={s} selected={question === s} onClick={() => setQuestion(s)} className="max-w-full">
                  <span className="truncate">{s}</span>
                </Chip>
              ))}
            </div>
          </div>
        )}
        <div className="rounded-[16px] border border-line bg-bg-elev p-3.5">
          <p className="text-[12.5px] font-medium text-fg-subtle">Your default team</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Pill icon={Bot}>{team.agents}</Pill>
            <Pill icon={Cpu}>{team.models}</Pill>
            <Pill icon={Brain}>{team.effort}</Pill>
            <Pill icon={Coins}>{`About ${team.cost}`}</Pill>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
