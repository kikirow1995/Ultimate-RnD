/** Settings → About: what the app is, where data lives, keyboard shortcuts, version and credits. */
import { HardDrive, KeyRound, Send, Sparkles } from 'lucide-react';
import { Logo } from '@/components/Brand';
import { Button, Kbd } from '@/components/ui';
import { go, paths } from '@/app/paths';
import { modKeyLabel } from '../format';
import { SettingsGroup, SettingsRow } from '../ui';
import { APP_VERSION } from '../version';

const PRIVACY = [
  {
    icon: HardDrive,
    label: 'Everything stays on this device',
    description: 'Documents, folders, notes, usage history and settings are stored in this browser. There is no Ultimate R&D server or account.',
  },
  {
    icon: Send,
    label: 'Only your Claude requests leave it',
    description: 'Research, chat and other AI features send requests straight to Anthropic with your key. Nothing is sent anywhere else.',
  },
  {
    icon: KeyRound,
    label: 'Your key is never exported',
    description: 'Backups and exports never include your API key.',
  },
];

function shortcuts(): { label: string; keys: string[] }[] {
  const mod = modKeyLabel();
  return [
    { label: 'Search and commands', keys: [mod, 'K'] },
    { label: 'Search', keys: ['/'] },
    { label: 'New research', keys: ['N'] },
    { label: 'Close a sheet or dialog', keys: ['Esc'] },
  ];
}

export function AboutSection() {
  return (
    <div className="flex flex-col gap-7">
      <div className="card relative overflow-hidden px-6 py-8 text-center sm:py-10">
        <div className="pointer-events-none absolute -top-20 left-1/2 size-72 -translate-x-1/2 rounded-full bg-accent-gradient opacity-[0.16] blur-3xl" aria-hidden />
        <div className="relative">
          <Logo size={68} className="mx-auto" />
          <h3 className="mt-5 text-[22px] font-semibold tracking-tight text-fg">
            Ultimate <span className="text-gradient">R&amp;D</span>
          </h3>
          <p className="mt-1 text-[13px] text-fg-subtle tabular">Version {APP_VERSION}</p>
          <p className="mx-auto mt-4 max-w-md text-[14.5px] leading-relaxed text-fg-muted">
            Your personal research lab. A team of Claude agents researches any topic and builds interactive documents, filed in
            folders as deep as you like.
          </p>
        </div>
      </div>

      <SettingsGroup title="Your data">
        {PRIVACY.map((p) => (
          <SettingsRow key={p.label} icon={p.icon} label={p.label} description={p.description} />
        ))}
      </SettingsGroup>

      <SettingsGroup title="Keyboard shortcuts" footer="Single-key shortcuts work when you’re not typing in a field.">
        {shortcuts().map((s) => (
          <SettingsRow key={s.label} label={s.label}>
            <span className="flex items-center gap-1">
              {s.keys.map((k) => (
                <Kbd key={k} className="h-6 min-w-6 text-[12px]">
                  {k}
                </Kbd>
              ))}
            </span>
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Welcome tour">
        <SettingsRow icon={Sparkles} label="See the welcome tour again" description="A quick walk through connecting Claude, your research team and installing the app.">
          <Button size="sm" variant="secondary" onClick={() => go(paths.welcome)}>
            Start tour
          </Button>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Credits">
        <p className="px-4 py-4 text-[13.5px] leading-relaxed text-fg-muted sm:px-5">
          Research and writing by Claude, from Anthropic. Built with React, Vite, Tailwind CSS, Dexie, Apache ECharts, Mermaid, KaTeX,
          Motion and Lucide icons. Set in Inter, Newsreader and JetBrains Mono.
        </p>
      </SettingsGroup>
    </div>
  );
}
