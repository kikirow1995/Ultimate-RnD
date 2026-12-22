import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { LucideIcon } from 'lucide-react';
import { Bot, Brain, Coins, Cpu, KeyRound, SlidersHorizontal, Telescope } from 'lucide-react';
import { Button, Chip, Sheet, Textarea } from '@/components/ui';
import { describeError } from '@/ai/client';
import { startDeepen } from '@/ai/jobs';
import { paths } from '@/app/paths';
import type { TocItem } from '@/doc/toc';
import { liveModelInfo } from '@/lib/modelsLive';
import { requestNotificationPermission } from '@/pwa/system';
import { useApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import type { Doc } from '@/types';
import { buildDeepenRequest, teamSummary } from '../logic/deepen';
import { deeperSuggestions } from '../logic/suggestions';

function Pill({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[12.5px] text-fg-muted">
      <Icon size={13} aria-hidden />
      {children}
    </span>
  );
}

/**
 * "Go deeper": a follow-up question researched by a team with your default settings. The
 * new sections and sources are added to this document; "Customise" opens the full composer.
 */
export function GoDeeperSheet({ doc, toc, open, onClose }: { doc: Doc; toc: TocItem[]; open: boolean; onClose: () => void }) {
  const [, navigate] = useLocation();
  const hasKey = !!useApiKey();
  const defaults = useSettings((s) => s.defaults);
  const team = useMemo(() => teamSummary(defaults), [defaults]);
  const suggestions = useMemo(() => deeperSuggestions(toc, doc.takeaways ?? []), [toc, doc.takeaways]);
  const [question, setQuestion] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (open) setStarting(false);
  }, [open]);

  const start = async () => {
    const q = question.trim();
    if (!q || starting) return;
    setStarting(true);
    const settings = getSettings();
    // Ask while we still have the tap, so the "done" notification can be shown later.
    if (settings.notifyOnComplete) void requestNotificationPermission();
    try {
      const request = buildDeepenRequest(doc.id, q, settings.defaults, liveModelInfo(settings.defaults.models.research));
      const jobId = await startDeepen(doc.id, request);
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
    useUI.getState().setComposerPrefill({ topic: question.trim() || doc.title, appendToDocId: doc.id });
    onClose();
    navigate(paths.newResearch);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Go deeper"
      description="A research team looks into a follow-up and adds new sections and sources to this document."
      size="md"
      footer={
        <>
          <Button variant="ghost" icon={SlidersHorizontal} onClick={customise} className="mr-auto">
            Customise
          </Button>
          <Button variant="primary" icon={Telescope} loading={starting} disabled={!question.trim() || !hasKey} onClick={() => void start()}>
            Start research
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
        <div>
          <label htmlFor="doc-deeper-q" className="text-[13px] font-medium text-fg-muted">
            What should the team look into?
          </label>
          <Textarea
            id="doc-deeper-q"
            data-autofocus
            rows={3}
            maxHeight={200}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start();
            }}
            placeholder="For example: how do these findings apply to small businesses in Europe?"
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
