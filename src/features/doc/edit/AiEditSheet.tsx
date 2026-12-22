import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { CircleAlert, KeyRound, RotateCcw, Sparkles, Square } from 'lucide-react';
import { Badge, Button, Chip, Select, Sheet, Spinner, Textarea } from '@/components/ui';
import { describeError } from '@/ai/client';
import { EDIT_PRESETS, editDocument } from '@/ai/edit';
import { paths } from '@/app/paths';
import { DocRenderer } from '@/doc/DocRenderer';
import type { TocItem } from '@/doc/toc';
import { countWords, truncate } from '@/lib/utils';
import { useApiKey } from '@/stores/apiKey';
import { toast } from '@/stores/ui';
import type { Doc } from '@/types';
import { applyEdit, undoEdit, type AppliedEdit } from '../lib/saveEdit';
import { contentToApply } from '../logic/applyEdit';
import { formatWordDelta } from '../logic/reading';
import { extractSection } from '../logic/sections';

/** Used until the AI module provides its own presets. */
const FALLBACK_PRESETS = [
  { id: 'shorter', label: 'Make it shorter', instruction: 'Make it about 30% shorter. Keep every key fact, figure and citation.' },
  { id: 'simpler', label: 'Simpler language', instruction: 'Rewrite in plain, simple language for a general reader. Keep the facts and citations.' },
  { id: 'table', label: 'Add a summary table', instruction: 'Add a table that summarises the main comparisons or figures, using the existing sources.' },
  { id: 'typos', label: 'Fix typos', instruction: 'Fix spelling, grammar and punctuation only. Do not change the meaning.' },
];

type Phase =
  | { name: 'compose' }
  | { name: 'streaming'; text: string }
  /**
   * `section`: the new text of the section edited (absent for the whole document).
   * `base`: the document's text the edit was made from; `sectionId`: the section edited.
   */
  | { name: 'result'; content: string; summary: string; section?: string; base: string; sectionId?: string }
  | { name: 'error'; title: string; message: string; retryable: boolean };

const ALL = '__all__';

export function AiEditSheet({ doc, toc, open, onClose }: { doc: Doc; toc: TocItem[]; open: boolean; onClose: () => void }) {
  const hasKey = !!useApiKey();
  const [instruction, setInstruction] = useState('');
  const [scope, setScope] = useState(ALL);
  const [phase, setPhase] = useState<Phase>({ name: 'compose' });
  const [saving, setSaving] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const presets = EDIT_PRESETS.length ? EDIT_PRESETS : FALLBACK_PRESETS;
  const sections = useMemo(() => toc.filter((t) => t.level <= 3), [toc]);
  // A section picked earlier may have been renamed or removed since: then it's the whole document
  // (which is also what the picker shows).
  const target = sections.find((s) => s.id === scope);
  const activeScope = target ? scope : ALL;
  const sectionLabel = target ? `“${target.text}”` : 'the whole document';

  // Start fresh each time the sheet opens; stop any edit still running when it closes.
  useEffect(() => {
    if (open) {
      setPhase({ name: 'compose' });
      return;
    }
    controller.current?.abort();
    controller.current = null;
  }, [open]);
  useEffect(() => () => controller.current?.abort(), []);

  const run = async () => {
    const text = instruction.trim();
    if (!text || !hasKey) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    const base = doc.content;
    const sectionId = activeScope === ALL ? undefined : activeScope;
    let streamed = '';
    let frame = 0;
    setPhase({ name: 'streaming', text: '' });
    try {
      const result = await editDocument({
        doc,
        instruction: text,
        sectionId,
        signal: ctrl.signal,
        onText: (d) => {
          streamed += d;
          frame ||= requestAnimationFrame(() => {
            frame = 0;
            if (!ctrl.signal.aborted) setPhase({ name: 'streaming', text: streamed });
          });
        },
        // The request is being sent again: start the preview over.
        onRestart: () => {
          streamed = '';
          cancelAnimationFrame(frame);
          frame = 0;
          if (!ctrl.signal.aborted) setPhase({ name: 'streaming', text: '' });
        },
      });
      cancelAnimationFrame(frame);
      if (!ctrl.signal.aborted) setPhase({ name: 'result', content: result.content, summary: result.summary, section: result.section, base, sectionId });
    } catch (err) {
      cancelAnimationFrame(frame);
      const info = describeError(err);
      if (info.kind === 'aborted') {
        if (controller.current === ctrl) setPhase({ name: 'compose' });
      } else setPhase({ name: 'error', title: info.kind === 'unknown' ? 'Couldn’t edit the document' : info.title, message: info.message, retryable: true });
    } finally {
      if (controller.current === ctrl) controller.current = null;
    }
  };

  const stop = () => {
    controller.current?.abort();
    setPhase({ name: 'compose' });
  };

  const undo = async (applied: AppliedEdit) => {
    try {
      const undone = await undoEdit(doc.id, applied);
      toast(
        undone
          ? { title: 'Edit undone' }
          : { title: 'Not undone', description: 'The document has changed since. The text from before the edit is in Versions.', tone: 'warning' },
      );
    } catch {
      toast({ title: 'Couldn’t undo the edit', description: 'The text from before it is in Versions.', tone: 'danger' });
    }
  };

  const apply = async (result: Extract<Phase, { name: 'result' }>) => {
    if (saving) return;
    setSaving(true);
    try {
      // If the document changed meanwhile (a follow-up finished, say), an edited section goes
      // back into the text as it is now, not over it.
      const applied = await applyEdit(doc.id, result, `Before AI edit: ${truncate(instruction.trim(), 60)}`);
      onClose();
      if (!applied) return;
      setInstruction('');
      toast({
        title: 'Changes applied',
        description: 'The previous text is saved in Versions.',
        tone: 'success',
        action: { label: 'Undo', onClick: () => void undo(applied) },
      });
    } catch {
      toast({ title: 'Couldn’t save the changes', description: 'Please try again.', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const footer =
    phase.name === 'compose' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" icon={Sparkles} disabled={!instruction.trim() || !hasKey} onClick={() => void run()}>
          Preview changes
        </Button>
      </>
    ) : phase.name === 'streaming' ? (
      <Button variant="secondary" icon={Square} onClick={stop}>
        Stop
      </Button>
    ) : phase.name === 'result' ? (
      // Three buttons wrap on a phone: each row is filled, so the primary one spans the second.
      <>
        <Button variant="ghost" className="max-sm:grow" onClick={onClose}>
          Discard
        </Button>
        <Button variant="secondary" icon={RotateCcw} className="max-sm:grow" onClick={() => setPhase({ name: 'compose' })}>
          Change request
        </Button>
        <Button variant="primary" loading={saving} className="max-sm:grow" onClick={() => void apply(phase)}>
          Apply changes
        </Button>
      </>
    ) : (
      <>
        <Button variant="ghost" onClick={() => setPhase({ name: 'compose' })}>
          Back
        </Button>
        {phase.retryable && (
          <Button variant="primary" icon={RotateCcw} onClick={() => void run()}>
            Try again
          </Button>
        )}
      </>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit with AI"
      description={phase.name === 'compose' ? 'Describe the change. You’ll see a preview before anything is saved.' : undefined}
      size="lg"
      tall={phase.name !== 'compose'}
      dismissible={phase.name !== 'streaming'}
      footer={footer}
    >
      {phase.name === 'compose' && (
        <div className="flex flex-col gap-4 pb-1">
          {!hasKey && (
            <div className="flex items-start gap-3 rounded-[16px] border border-line bg-surface-2 p-3.5">
              <KeyRound size={18} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
              <p className="flex-1 text-[13.5px] leading-snug text-fg-muted">
                Connect your Claude account to edit with AI.{' '}
                <Link href={paths.settings('account')} className="font-semibold text-accent-ink underline-offset-2 hover:underline">
                  Open Settings
                </Link>
              </p>
            </div>
          )}
          <div>
            <label htmlFor="doc-ai-edit" className="text-[13px] font-medium text-fg-muted">
              What should change?
            </label>
            <Textarea
              id="doc-ai-edit"
              data-autofocus
              rows={3}
              maxHeight={220}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void run();
              }}
              placeholder="For example: Tighten the introduction and add a comparison table of the main options"
              className="mt-1.5 min-h-[92px] text-base sm:text-[14.5px]"
            />
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Suggestions">
            {presets.map((p) => (
              <Chip key={p.id} selected={instruction === p.instruction} onClick={() => setInstruction(p.instruction)}>
                {p.label}
              </Chip>
            ))}
          </div>
          {sections.length > 0 && (
            <div>
              <label htmlFor="doc-ai-scope" className="text-[13px] font-medium text-fg-muted">
                Apply to
              </label>
              <div className="mt-1.5">
                <Select id="doc-ai-scope" value={activeScope} onChange={(e) => setScope(e.target.value)} className="text-base sm:text-[14.5px]">
                  <option value={ALL}>The whole document</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.level === 3 ? `\u2003${s.text}` : s.text}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
        </div>
      )}

      {phase.name === 'streaming' && (
        <div className="flex flex-col gap-3 pb-2" aria-live="polite">
          <p className="flex items-center gap-2.5 text-[14px] text-fg-muted">
            <Spinner size={16} />
            Rewriting {sectionLabel}…
          </p>
          <div className="doc-caret rounded-[16px] border border-line bg-bg-elev p-4">
            {phase.text.trim() ? (
              <DocRenderer content={phase.text} sources={doc.sources} streaming compact idPrefix="ai-live-" />
            ) : (
              <div className="space-y-2.5" aria-hidden>
                {[90, 100, 76].map((w) => (
                  <div key={w} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {phase.name === 'result' && (
        <ResultView
          doc={doc}
          scope={activeScope}
          content={phase.content}
          section={phase.section}
          summary={phase.summary}
          stale={contentToApply(phase, doc.content).stale}
        />
      )}

      {phase.name === 'error' && (
        <div role="alert" className="flex items-start gap-3 rounded-[16px] border border-danger/25 bg-danger-soft p-4">
          <CircleAlert size={19} className="mt-0.5 shrink-0 text-danger" aria-hidden />
          <div>
            <p className="text-[15px] font-semibold text-fg">{phase.title}</p>
            <p className="mt-0.5 text-[14px] text-fg-muted">{phase.message}</p>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function ResultView({
  doc,
  scope,
  content,
  section,
  summary,
  stale,
}: {
  doc: Doc;
  scope: string;
  content: string;
  section?: string;
  summary: string;
  /** The document changed after the edit started, and applying would replace that newer text. */
  stale?: boolean;
}) {
  // A section edit shows just the new section: found by the edit itself, as its heading (and
  // so its id) may have changed.
  const preview = scope === ALL ? content : (section ?? extractSection(content, scope) ?? content);
  const before = scope === ALL ? doc.content : (extractSection(doc.content, scope) ?? doc.content);
  const delta = formatWordDelta(countWords(before), countWords(preview));

  return (
    <div className="flex flex-col gap-4 pb-2">
      <div className="rounded-[16px] border border-accent/25 bg-accent-soft/50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles size={16} className="text-accent-ink" aria-hidden />
          <p className="text-[14px] font-semibold text-fg">What changed</p>
          <Badge tone="neutral" className="ml-auto">
            {delta}
          </Badge>
        </div>
        <p className="mt-1.5 text-[14px] leading-relaxed text-fg-muted">{summary.trim() || 'The text was revised as you asked.'}</p>
      </div>
      {stale && (
        <div role="status" className="flex items-start gap-3 rounded-[16px] border border-warning/25 bg-warning-soft p-3.5">
          <CircleAlert size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <p className="text-[13.5px] leading-snug text-fg-muted">
            This document changed while Claude was editing it. Applying replaces those changes too, but the current text is kept in Versions.
          </p>
        </div>
      )}
      <div>
        <p className="mb-2 text-[12px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">Preview</p>
        <div className="rounded-[16px] border border-line bg-bg-elev p-4">
          <DocRenderer content={preview} sources={doc.sources} compact idPrefix="ai-preview-" />
        </div>
      </div>
    </div>
  );
}
