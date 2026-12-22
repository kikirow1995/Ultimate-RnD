/** Platform-aware "add to Home Screen" steps with the native install prompt where the browser offers one. */
import { CircleCheck, Download } from 'lucide-react';
import { Button } from '@/components/ui';
import { openInstallSheet, promptInstall, type InstallState } from '@/pwa/install';
import { pickGuide } from '@/pwa/installGuides';
import { OwnLibraryNote } from '@/pwa/OwnLibraryNote';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { Note } from '../ui';

async function install() {
  try {
    if (await promptInstall()) toast({ tone: 'success', title: 'Installing Ultimate R&D', description: 'Open it from your Home Screen or app list.' });
  } catch {
    openInstallSheet();
  }
}

export function InstallGuide({ state, className }: { state: InstallState; className?: string }) {
  if (state.installed) {
    return (
      <Note icon={CircleCheck} tone="success" title="You’re using the installed app" className={className}>
        Ultimate R&amp;D is on this device. Open it from your Home Screen, dock or app list.
      </Note>
    );
  }
  // The same instructions as the install sheet: for this exact device, browser and version.
  const guide = pickGuide(state);
  return (
    <div className={cn('flex flex-col gap-4', className)} data-guide={guide.id}>
      <OwnLibraryNote state={state} />
      {guide.intro && <p className="text-[14px] leading-relaxed text-fg-muted [&_b]:font-semibold [&_b]:text-fg">{guide.intro}</p>}
      {guide.steps.length > 0 && (
        <ol className="flex flex-col gap-3">
          {guide.steps.map((step, i) => (
            <li key={i} className="flex items-center gap-3.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-[14px] font-semibold text-fg-muted tabular" aria-hidden>
                {i + 1}
              </span>
              <span className="text-[14px] leading-snug text-fg-muted [&_b]:font-semibold [&_b]:text-fg">
                <span className="sr-only">Step {i + 1}: </span>
                {step.text}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        {state.canPrompt && (
          <Button variant="primary" icon={Download} onClick={() => void install()}>
            Install app
          </Button>
        )}
        <Button variant={state.canPrompt ? 'ghost' : 'secondary'} onClick={openInstallSheet}>
          {state.canPrompt ? 'Other ways to install' : 'Show me how'}
        </Button>
      </div>
    </div>
  );
}
