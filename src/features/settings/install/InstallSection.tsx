/** Settings → Install app: whether the app is installed, why to install it, and how. */
import { Bell, Smartphone, WifiOff, Zap, type LucideIcon } from 'lucide-react';
import { Logo } from '@/components/Brand';
import { Badge } from '@/components/ui';
import { useInstallState } from '@/pwa/install';
import { SectionHeading, SettingsGroup } from '../ui';
import { InstallGuide } from './InstallGuide';

const BENEFITS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Zap, title: 'Opens instantly', body: 'Full screen, without browser bars, one tap from your Home Screen or dock.' },
  { icon: WifiOff, title: 'Works offline', body: 'Read and organise your library without a connection.' },
  { icon: Bell, title: 'Notifications', body: 'Hear when research finishes. On iPhone and iPad this needs the installed app.' },
  { icon: Smartphone, title: 'Feels at home', body: 'Its own icon, its own window, and it remembers where you were.' },
];

export function InstallSection() {
  const state = useInstallState();
  return (
    <div className="flex flex-col gap-7">
      <div className="card relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-accent-gradient opacity-[0.12] blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-4">
          <Logo size={56} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SectionHeading className="text-[17px] font-semibold tracking-tight text-fg">Ultimate R&amp;D app</SectionHeading>
              <Badge tone={state.installed ? 'success' : 'neutral'} dot={state.installed}>
                {state.installed ? 'Installed' : 'Not installed'}
              </Badge>
            </div>
            <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">
              {state.installed ? 'You’re all set. It runs like any other app on this device.' : 'Add it to your Home Screen to use it like a native app, every day.'}
            </p>
          </div>
        </div>
        <InstallGuide state={state} className="relative mt-5" />
      </div>

      <SettingsGroup title="Why install">
        <ul className="grid gap-px bg-line sm:grid-cols-2">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3 bg-surface px-4 py-4 sm:px-5">
              <Icon size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-fg">{title}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </SettingsGroup>
    </div>
  );
}
