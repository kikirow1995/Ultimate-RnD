import { ArrowRight, Lightbulb, Route, Smartphone, Upload } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { DocCover } from '@/components/Brand';
import { Button } from '@/components/ui';
import { openImporter } from '@/features/library/sheets';
import { SAMPLE_DOC } from '@/lib/sample';
import { getTemplate } from '@/lib/templates';
import { openInstallSheet, useInstallState } from '@/pwa/install';
import { useUI } from '@/stores/ui';
import { stagger, Section } from '../ui';
import { openSampleDocument } from './Callouts';
import { HOSTED } from '@/lib/hosted';

const EXAMPLES = [
  { templateId: 'explainer', topic: 'How do large language models actually work?', blurb: 'A clear explainer with diagrams, analogies and a glossary.' },
  { templateId: 'compare', topic: 'Notion vs Obsidian vs Logseq for a personal knowledge base', blurb: 'A side-by-side scorecard, pros and cons, and a verdict.' },
  { templateId: 'market', topic: 'The global market for home heat pumps', blurb: 'Market size, growth charts, segments and the main players.' },
] as const;

const card =
  'group relative flex min-w-0 rounded-[22px] border border-line bg-surface text-left shadow-card transition-[border-color,transform,box-shadow] duration-200 outline-none hover:-translate-y-0.5 hover:border-line-strong focus-visible:shadow-[0_0_0_2px_var(--focus-ring)] active:scale-[0.99]';

/** The empty library: example topics, the sample document and importing. */
export function WelcomeMain({ step }: { step: number }) {
  const setPrefill = useUI((s) => s.setComposerPrefill);
  return (
    <>
      <Section title="Try one of these" icon={Lightbulb} step={step}>
        <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-0.5 pb-2 scrollbar-none sm:mx-0 sm:grid sm:overflow-visible sm:px-0 sm:pb-0 @2xl:grid-cols-3">
          {EXAMPLES.map((ex, i) => {
            const t = getTemplate(ex.templateId);
            return (
              <button
                key={ex.templateId}
                type="button"
                onClick={() => {
                  setPrefill({ topic: ex.topic, templateId: ex.templateId });
                  go(paths.newResearch);
                }}
                className={`${card} w-[min(80vw,300px)] shrink-0 animate-fade-up snap-start flex-col p-4 sm:w-auto sm:p-5`}
                style={stagger(step + i + 1)}
              >
                <span className="flex items-center gap-2 text-[12px] font-medium text-fg-subtle">
                  <span className="text-[15px]" aria-hidden>
                    {t.emoji}
                  </span>
                  {t.name}
                </span>
                <span className="mt-2.5 font-display text-[19px] leading-snug font-medium text-balance text-fg">{ex.topic}</span>
                <span className="mt-2 text-[13px] leading-relaxed text-fg-muted">{ex.blurb}</span>
                <span className="mt-auto inline-flex items-center gap-1 pt-4 text-[13px] font-medium text-accent-ink">
                  Research this
                  <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <div className="grid gap-3 @2xl:grid-cols-2">
        <button type="button" onClick={() => void openSampleDocument()} className={`${card} animate-fade-up overflow-hidden`} style={stagger(step + 4)}>
          <DocCover hue={SAMPLE_DOC.hue} seed={SAMPLE_DOC.title} emoji={SAMPLE_DOC.emoji} variant="card" className="w-[104px] shrink-0 sm:w-[124px]" />
          <span className="min-w-0 flex-1 p-4">
            <span className="block text-[12px] font-medium text-fg-subtle">Sample document</span>
            <span className="mt-1 block text-[15.5px] leading-snug font-semibold text-fg">{SAMPLE_DOC.title}</span>
            <span className="mt-1 block text-[13px] leading-relaxed text-fg-muted">Charts, a calculator and sources. See what Claude makes.</span>
          </span>
        </button>
        <button type="button" onClick={() => openImporter()} className={`${card} animate-fade-up items-start gap-3.5 p-4`} style={stagger(step + 5)}>
          <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-surface-2 text-fg-muted transition-colors group-hover:text-accent-ink">
            <Upload size={20} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-[15.5px] font-semibold text-fg">Import files</span>
            <span className="mt-1 block text-[13px] leading-relaxed text-fg-muted">
              Bring in {HOSTED ? '' : 'PDFs, '}Word, Markdown, text or web pages. Claude can sort them into folders later.
            </span>
          </span>
        </button>
      </div>
    </>
  );
}

const STEPS = [
  { title: 'Ask', text: 'Type a topic or a question. Pick a template, or let Claude decide the shape.' },
  { title: 'Agents research', text: 'A team of agents searches the web, reads the sources and writes it up.' },
  { title: 'Read and keep', text: 'You get an interactive document with charts and citations, filed in your library.' },
] as const;

/** Side column of the empty library: how it works, and installing the app. */
export function WelcomeSide({ step }: { step: number }) {
  const { installed } = useInstallState();
  return (
    <>
      <Section title="How it works" icon={Route} step={step}>
        <ol className="card divide-y divide-line">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3.5 p-4">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent-ink tabular">{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-fg">{s.title}</span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-fg-muted">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </Section>
      {!installed && !HOSTED && (
        <section aria-label="Install the app" className="card animate-fade-up p-4" style={stagger(step + 1)}>
          <div className="flex items-start gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-surface-2 text-fg-muted">
              <Smartphone size={19} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-fg">Put it on your Home Screen</h2>
              <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">It opens full screen like an app, and your library is there even without a connection.</p>
              <Button size="sm" className="mt-3" onClick={openInstallSheet}>
                Add to Home Screen
              </Button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
