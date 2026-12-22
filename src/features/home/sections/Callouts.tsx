import { useState } from 'react';
import { KeyRound, WandSparkles, X } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button } from '@/components/ui';
import { openOrganizer } from '@/features/library/sheets';
import { openOrAddSample } from '@/features/settings/sample';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { ROOT_ID, type DocSummary } from '@/types';
import { stagger } from '../ui';

export async function openSampleDocument(): Promise<void> {
  try {
    const { doc } = await openOrAddSample();
    go(paths.doc(doc.id));
  } catch {
    toast({ title: 'Couldn’t open the sample document', description: 'Please try again.', tone: 'danger' });
  }
}

/** Shown until a Claude API key is connected. */
export function ConnectCard({ step }: { step: number }) {
  return (
    <section
      aria-labelledby="home-connect"
      className="relative isolate animate-fade-up overflow-hidden rounded-[24px] border border-accent/25 bg-surface p-5 shadow-card sm:p-6"
      style={stagger(step)}
    >
      <div aria-hidden className="absolute inset-0 -z-10 bg-accent-gradient opacity-[0.07]" />
      <div aria-hidden className="absolute -top-16 -right-10 -z-10 size-48 rounded-full bg-accent/25 blur-3xl" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        <div className="flex items-start gap-3.5 sm:contents">
          <span className="grid size-11 shrink-0 place-items-center rounded-[15px] bg-accent-gradient text-on-accent shadow-glow sm:size-12 sm:rounded-[16px]">
            <KeyRound size={21} strokeWidth={2.1} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="home-connect" className="text-[17px] leading-snug font-semibold tracking-tight text-fg">
              Connect Claude to start researching
            </h2>
            <p className="mt-1 max-w-xl text-[14px] leading-relaxed text-fg-muted">
              Add an API key from the Claude Console once (it’s separate from a claude.ai subscription). It stays on this device, and you
              choose the model, effort and how many agents work for you.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="primary" icon={KeyRound} onClick={() => go(paths.settings('account'))}>
            Connect Claude
          </Button>
          <Button variant="secondary" onClick={() => void openSampleDocument()}>
            See a sample
          </Button>
        </div>
      </div>
    </section>
  );
}

const TIDY_KEY = 'urnd-home-tidy-dismissed';

function dismissedAt(): number {
  try {
    return Number(localStorage.getItem(TIDY_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Suggests the organiser when documents pile up at the top level. Dismissing hides it
 * until even more pile up.
 */
export function TidyUpCard({ unfiled, step, className }: { unfiled: DocSummary[]; step: number; className?: string }) {
  const [dismissed, setDismissed] = useState(dismissedAt);
  const n = unfiled.length;
  if (n <= dismissed) return null;

  const dismiss = () => {
    setDismissed(n);
    try {
      localStorage.setItem(TIDY_KEY, String(n));
    } catch {
      /* storage blocked: hidden for this visit only */
    }
  };

  return (
    <section
      aria-labelledby="home-tidy"
      className={cn('relative animate-fade-up rounded-[22px] border border-line bg-surface p-4 shadow-card sm:p-5', className)}
      style={stagger(step)}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        title="Not now"
        className="absolute top-2.5 right-2.5 grid size-8 place-items-center rounded-full text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <X size={15} />
      </button>
      <div className="flex items-start gap-3.5 pr-6">
        <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-accent-soft text-accent-ink">
          <WandSparkles size={19} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="home-tidy" className="text-[15px] font-semibold text-fg">
            Tidy up your library
          </h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-fg-muted">
            {n} documents are loose at the top level. Claude can sort them into folders, and you check the plan before anything moves.
          </p>
          <Button
            variant="soft"
            size="sm"
            icon={WandSparkles}
            className="mt-3"
            onClick={() => openOrganizer({ folderId: ROOT_ID, docIds: unfiled.map((d) => d.id), selectionLabel: `${n} unfiled documents` })}
          >
            Organise them
          </Button>
        </div>
      </div>
    </section>
  );
}
