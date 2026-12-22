/** Settings → About: what the app is, updates, where data lives, keyboard shortcuts, version and credits. */
import { useState } from 'react';
import { HardDrive, KeyRound, RefreshCw, Send, Sparkles } from 'lucide-react';
import { Logo } from '@/components/Brand';
import { Button, Kbd } from '@/components/ui';
import { go, paths } from '@/app/paths';
import { timeAgo } from '@/lib/utils';
import { applyUpdate, checkForUpdate, useUpdateState, type CheckResult, type UpdateState } from '@/pwa/updates';
import { modKeyLabel } from '../format';
import { SectionHeading, SettingsGroup, SettingsRow } from '../ui';
import { APP_VERSION } from '../version';
import { HOSTED } from '@/lib/hosted';

const PRIVACY = HOSTED
  ? [
      {
        icon: HardDrive,
        label: 'Private to your Claude account',
        description: 'Your documents, folders, notes and settings are saved in your own private space in Claude, with a working copy on this device. Nobody you share this page with can see them.',
      },
      {
        icon: Send,
        label: 'Claude does the work',
        description: 'Research, chat and other AI features go to Claude on your own plan. Web searches go to Claude’s search providers. Nothing is sent anywhere else.',
      },
    ]
  : [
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

interface Shortcut {
  label: string;
  keys: string[];
}

/** Every keyboard shortcut in the app, grouped by where it works. */
export function shortcutGroups(): { title: string; footer?: string; items: Shortcut[] }[] {
  const mod = modKeyLabel();
  return [
    {
      title: 'Keyboard shortcuts',
      footer: 'Single-key shortcuts work when you’re not typing in a field.',
      items: [
        { label: 'Search and commands', keys: [mod, 'K'] },
        { label: 'Search', keys: ['/'] },
        { label: 'New research', keys: ['N'] },
        { label: 'Research what you typed in search, straight away', keys: [mod, '↵'] },
        { label: 'Close a sheet or dialog', keys: ['Esc'] },
        { label: 'Go to the latest notification', keys: ['F8'] },
      ],
    },
    {
      title: 'In a document',
      footer: 'On a computer, while reading.',
      items: [
        { label: 'Ask about this document', keys: ['A'] },
        { label: 'Contents', keys: ['T'] },
        { label: 'Add to or remove from Favourites', keys: ['F'] },
        { label: 'Edit with AI', keys: ['E'] },
        { label: 'Edit the Markdown', keys: ['M'] },
        { label: 'Go deeper', keys: ['D'] },
        { label: 'Close the side panel', keys: ['Esc'] },
      ],
    },
    {
      title: 'In the library',
      items: [
        { label: 'Select everything shown', keys: [mod, 'A'] },
        { label: 'Move the selection to the Bin', keys: ['Delete'] },
        { label: 'Leave selection', keys: ['Esc'] },
      ],
    },
  ];
}

/** What the Updates row says and offers, from the update state and the last check made here. */
export function updateStatus(
  u: Pick<UpdateState, 'needRefresh' | 'supported' | 'checking' | 'lastChecked'>,
  result: CheckResult | null,
  now = Date.now(),
): { text: string; action: 'apply' | 'check' | null } {
  if (u.needRefresh) return { text: 'A new version is ready. Reload to start using it.', action: 'apply' };
  if (!u.supported) return { text: 'Automatic updates aren’t available in this browser. Reload the page to get the latest version.', action: null };
  if (u.checking) return { text: 'Checking for a new version…', action: 'check' };
  if (result === 'offline') return { text: 'You’re offline. Connect to the internet to check for a new version.', action: 'check' };
  if (result === 'failed') return { text: 'Couldn’t check for a new version. Try again in a moment.', action: 'check' };
  if (result === 'up-to-date' && u.lastChecked) return { text: `You have the latest version. Checked ${timeAgo(u.lastChecked, now)}.`, action: 'check' };
  return { text: 'New versions download in the background. You’ll see a message when one is ready.', action: 'check' };
}

function UpdatesGroup() {
  const u = useUpdateState();
  const [result, setResult] = useState<CheckResult | null>(null);
  const [applying, setApplying] = useState(false);
  const status = updateStatus(u, result);
  const apply = async () => {
    setApplying(true);
    try {
      await applyUpdate();
    } finally {
      setApplying(false);
    }
  };
  return (
    <SettingsGroup title="Updates">
      <SettingsRow icon={RefreshCw} label={`Version ${APP_VERSION}`} description={<span role="status">{status.text}</span>}>
        {status.action === 'apply' ? (
          <Button size="sm" variant="primary" loading={applying} onClick={() => void apply()}>
            Reload to update
          </Button>
        ) : status.action === 'check' ? (
          <Button size="sm" variant="secondary" loading={u.checking} onClick={() => void checkForUpdate().then(setResult)}>
            Check for updates
          </Button>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}

export function AboutSection() {
  return (
    <div className="flex flex-col gap-7">
      <div className="card relative overflow-hidden px-6 py-8 text-center sm:py-10">
        <div className="pointer-events-none absolute -top-20 left-1/2 size-72 -translate-x-1/2 rounded-full bg-accent-gradient opacity-[0.16] blur-3xl" aria-hidden />
        <div className="relative">
          <Logo size={68} className="mx-auto" />
          <SectionHeading className="mt-5 text-[22px] font-semibold tracking-tight text-fg">
            Ultimate <span className="text-gradient">R&amp;D</span>
          </SectionHeading>
          <p className="mt-1 text-[13px] text-fg-subtle tabular">Version {APP_VERSION}</p>
          <p className="mx-auto mt-4 max-w-md text-[14.5px] leading-relaxed text-fg-muted">
            Your personal research lab. A team of Claude agents researches any topic and builds interactive documents, filed in
            folders as deep as you like.
          </p>
        </div>
      </div>

      {!HOSTED && <UpdatesGroup />}

      <SettingsGroup title="Your data">
        {PRIVACY.map((p) => (
          <SettingsRow key={p.label} icon={p.icon} label={p.label} description={p.description} />
        ))}
      </SettingsGroup>

      {shortcutGroups().map((group) => (
        <SettingsGroup key={group.title} title={group.title} footer={group.footer}>
          {group.items.map((s) => (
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
      ))}

      <SettingsGroup title="Welcome tour">
        <SettingsRow icon={Sparkles} label="See the welcome tour again" description={HOSTED ? 'A quick walk through what the app does and your research team.' : 'A quick walk through connecting Claude, your research team and installing the app.'}>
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
