/** "Install Ultimate R&D": why, and how on this exact device and browser. Rendered once by PwaHost. */
import { useState } from 'react';
import { Bell, BellRing, Check, CircleCheck, Download, Link2, Maximize2, WifiOff, X, type LucideIcon } from 'lucide-react';
import { Logo } from '@/components/Brand';
import { Button, Sheet } from '@/components/ui';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { closeInstallSheet, promptInstall, useInstallSheetOpen, useInstallState, type InstallState } from './install';
import { pickGuide } from './installGuides';
import { OwnLibraryNote } from './OwnLibraryNote';
import { notificationPermission, requestNotificationPermission } from './system';

function Benefit({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-surface-2 px-3 py-3 sm:px-3.5">
      <Icon size={18} strokeWidth={2} className="text-accent-ink" aria-hidden />
      <span className="text-[13px] leading-tight font-semibold text-fg">{title}</span>
      <span className="text-[12px] leading-snug text-fg-subtle">{body}</span>
    </li>
  );
}

function Hero({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center px-2 pt-2 text-center sm:pt-4">
      <div className="relative">
        <div className="absolute inset-0 scale-150 rounded-full bg-accent-gradient opacity-25 blur-2xl" aria-hidden />
        <Logo size={68} className="relative" />
      </div>
      <h2 id={TITLE_ID} className="mt-4 text-[21px] leading-tight font-semibold tracking-tight text-balance text-fg">
        {title}
      </h2>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-balance text-fg-muted">{subtitle}</p>
    </div>
  );
}

async function copyAppLink() {
  const url = `${location.origin}${location.pathname}`;
  try {
    await navigator.clipboard.writeText(url);
    toast({ tone: 'success', title: 'Link copied', description: 'Paste it into your browser’s address bar.' });
  } catch {
    toast({ title: 'Copy this link', description: url, duration: 10000 });
  }
}

function Guide({ state }: { state: InstallState }) {
  const guide = pickGuide(state);
  const [installing, setInstalling] = useState(false);

  const install = async () => {
    setInstalling(true);
    try {
      if (await promptInstall()) {
        toast({ tone: 'success', title: 'Installing Ultimate R&D', description: 'Open it from your Home Screen, dock or app list.' });
        closeInstallSheet();
      }
    } finally {
      setInstalling(false);
    }
  };

  const phone = state.platform === 'ios' || state.platform === 'android';
  return (
    <div className="flex flex-col gap-5" data-guide={guide.id}>
      <Hero
        title={phone ? 'Put Ultimate R&D on your Home Screen' : 'Install Ultimate R&D'}
        subtitle={phone ? 'One tap away, full screen, ready whenever an idea strikes.' : 'Its own window, one click from your dock or taskbar.'}
      />
      <ul className="grid grid-cols-3 gap-2">
        <Benefit icon={Maximize2} title="Full screen" body={phone ? 'No browser bars, just your lab.' : 'No tabs or browser bars.'} />
        <Benefit icon={WifiOff} title="Reads offline" body="Your library opens anywhere." />
        <Benefit
          icon={Bell}
          title="Notifies you"
          body={state.platform === 'ios' ? 'When research is done. iPhone needs the installed app.' : 'When research is done.'}
        />
      </ul>

      <OwnLibraryNote state={state} />

      {state.canPrompt && (
        <Button variant="primary" size="lg" icon={Download} fullWidth loading={installing} onClick={() => void install()}>
          Install app
        </Button>
      )}

      <section aria-labelledby="install-steps-title" className="flex flex-col gap-3.5">
        <h3 id="install-steps-title" className="text-[13px] font-semibold tracking-[-0.005em] text-fg-muted">
          {state.canPrompt ? `Or ${guide.title.charAt(0).toLowerCase()}${guide.title.slice(1)}` : guide.title}
        </h3>
        {guide.intro && <p className="-mt-1.5 text-[14px] leading-relaxed text-fg-muted [&_b]:font-semibold [&_b]:text-fg">{guide.intro}</p>}
        {guide.steps.length > 0 && (
          <ol className="flex flex-col gap-4">
            {guide.steps.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent-ink" aria-hidden>
                  {i + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-0.5">
                  <p className="text-[14.5px] leading-snug text-fg-muted [&_b]:font-semibold [&_b]:text-fg">
                    <span className="sr-only">Step {i + 1}: </span>
                    {step.text}
                  </p>
                  {step.art}
                </div>
              </li>
            ))}
          </ol>
        )}
        {guide.note && <p className="text-[12.5px] leading-relaxed text-fg-subtle">{guide.note}</p>}
        {guide.copyLink && (
          <div>
            <Button variant="secondary" size="sm" icon={Link2} onClick={() => void copyAppLink()}>
              Copy link
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

function Installed({ state }: { state: InstallState }) {
  const [permission, setPermission] = useState(() => notificationPermission());
  const turnOn = async () => {
    const res = await requestNotificationPermission();
    setPermission(res);
    if (res === 'granted') toast({ tone: 'success', title: 'Notifications are on', description: 'You’ll hear when research finishes.' });
    else if (res === 'denied') toast({ title: 'Notifications are blocked', description: 'You can allow them in your device’s settings for Ultimate R&D.' });
  };
  return (
    <div className="flex flex-col items-center gap-5 px-1 pt-2 pb-1 text-center sm:pt-4">
      <div className="relative">
        <div className="absolute inset-0 scale-150 rounded-full bg-success opacity-25 blur-2xl" aria-hidden />
        <span className="relative grid size-[68px] place-items-center rounded-[22px] bg-success text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
          <Check size={36} strokeWidth={2.6} aria-hidden />
        </span>
      </div>
      <div>
        <h2 id={TITLE_ID} className="text-[21px] font-semibold tracking-tight text-fg">
          You’re all set
        </h2>
        <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-balance text-fg-muted">
          {state.standalone
            ? `You’re using the installed app. Open it any time from ${state.platform === 'desktop' ? 'your dock, taskbar or Start menu' : 'your Home Screen'}.`
            : state.platform === 'desktop'
              ? 'Ultimate R&D is installed. Open it from your dock, taskbar or Start menu to get its own window.'
              : 'Ultimate R&D is installed. Open it from your Home Screen for the full-screen app.'}
        </p>
      </div>
      {permission === 'default' && (
        <div className="flex w-full flex-wrap items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-left">
          <BellRing size={18} className="shrink-0 text-accent-ink" aria-hidden />
          <p className="min-w-[10rem] flex-1 text-[13.5px] leading-snug text-fg-muted">Get a notification when research finishes while you’re doing something else.</p>
          <Button size="sm" variant="secondary" onClick={() => void turnOn()}>
            Turn on
          </Button>
        </div>
      )}
      {permission === 'granted' && (
        <p className="flex items-center gap-2 text-[13px] text-fg-subtle">
          <CircleCheck size={15} className="text-success" aria-hidden />
          Notifications are on
        </p>
      )}
    </div>
  );
}

const TITLE_ID = 'install-sheet-title';

export function InstallSheet() {
  const open = useInstallSheetOpen();
  const state = useInstallState();
  return (
    <Sheet
      open={open}
      onClose={closeInstallSheet}
      size="md"
      bare
      ariaLabelledBy={TITLE_ID}
      bodyClassName="pt-1"
      footer={
        <Button variant={state.installed ? 'primary' : 'ghost'} onClick={closeInstallSheet} className={cn('sm:w-auto', 'w-full')}>
          {state.installed ? 'Done' : 'Not now'}
        </Button>
      }
    >
      <div className="relative">
        <button
          type="button"
          onClick={closeInstallSheet}
          aria-label="Close"
          className="absolute -top-0.5 -right-2 z-10 grid size-9 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg sm:-right-3 sm:top-2"
        >
          <X size={19} />
        </button>
        {state.installed ? <Installed state={state} /> : <Guide state={state} />}
      </div>
    </Sheet>
  );
}
