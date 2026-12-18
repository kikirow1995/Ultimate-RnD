/** Platform-aware "add to Home Screen" steps with the native install prompt where the browser offers one. */
import type { ReactNode } from 'react';
import { CircleCheck, Download, EllipsisVertical, MonitorDown, Share, SquarePlus, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui';
import { openInstallSheet, promptInstall, type InstallPlatform, type InstallState } from '@/pwa/install';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { Note } from '../ui';

const STEPS: Record<InstallPlatform, { icon: LucideIcon; text: ReactNode }[]> = {
  ios: [
    { icon: Share, text: <>Tap <b>Share</b> in the browser’s toolbar.</> },
    { icon: SquarePlus, text: <>Scroll down and choose <b>Add to Home Screen</b>.</> },
    { icon: CircleCheck, text: <>Tap <b>Add</b>. Ultimate R&amp;D appears on your Home Screen.</> },
  ],
  android: [
    { icon: EllipsisVertical, text: <>Open the browser menu (<b>⋮</b>).</> },
    { icon: SquarePlus, text: <>Choose <b>Install app</b> or <b>Add to Home screen</b>.</> },
    { icon: CircleCheck, text: <>Confirm. Ultimate R&amp;D appears with your other apps.</> },
  ],
  desktop: [
    { icon: MonitorDown, text: <>Click the <b>install</b> icon at the right of the address bar.</> },
    { icon: EllipsisVertical, text: <>Or open the browser menu and choose <b>Install Ultimate R&amp;D</b>. In Safari, choose <b>File → Add to Dock</b>.</> },
    { icon: CircleCheck, text: <>It opens in its own window, from your dock, taskbar or Start menu.</> },
  ],
  other: [
    { icon: EllipsisVertical, text: <>Open your browser’s menu or share button.</> },
    { icon: SquarePlus, text: <>Look for <b>Install app</b> or <b>Add to Home Screen</b>.</> },
    { icon: CircleCheck, text: <>Confirm, then open Ultimate R&amp;D from your Home Screen.</> },
  ],
};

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
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <ol className="flex flex-col gap-3">
        {STEPS[state.platform].map(({ icon: Icon, text }, i) => (
          <li key={i} className="flex items-center gap-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-muted" aria-hidden>
              <Icon size={17} strokeWidth={2} />
            </span>
            <span className="text-[14px] leading-snug text-fg-muted [&_b]:font-semibold [&_b]:text-fg">
              <span className="sr-only">Step {i + 1}: </span>
              {text}
            </span>
          </li>
        ))}
      </ol>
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
