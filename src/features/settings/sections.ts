import { ChartColumn, Database, FlaskConical, Info, KeyRound, Palette, Smartphone, type LucideIcon } from 'lucide-react';
import type { SettingsSection } from '@/app/paths';
import { HOSTED } from '@/lib/hosted';

export interface SectionMeta {
  id: SettingsSection;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Background of the section's icon tile (a design-system colour). */
  tint: string;
}

const ALL: SectionMeta[] = [
  {
    id: 'account',
    label: HOSTED ? 'Your Claude plan' : 'Claude account',
    description: HOSTED ? 'How this app works with your plan, and the models you can pick.' : 'Connect your API key and see which models you can use.',
    icon: KeyRound,
    tint: 'var(--accent-gradient)',
  },
  {
    id: 'research',
    label: 'Research defaults',
    description: 'Models, effort, team size and how research runs.',
    icon: FlaskConical,
    tint: 'var(--folder-indigo)',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Theme, accent colour and reading comfort.',
    icon: Palette,
    tint: 'var(--folder-pink)',
  },
  {
    id: 'usage',
    label: 'Usage & spending',
    description: 'What your research has cost, with an optional monthly budget.',
    icon: ChartColumn,
    tint: 'var(--folder-green)',
  },
  {
    id: 'data',
    label: 'Data',
    description: 'Backups, imports, the sample document and resets.',
    icon: Database,
    tint: 'var(--folder-amber)',
  },
  {
    id: 'install',
    label: 'Install app',
    description: 'Put Ultimate R&D on your Home Screen or dock.',
    icon: Smartphone,
    tint: 'var(--folder-cyan)',
  },
  {
    id: 'about',
    label: 'About',
    description: HOSTED ? 'Version, privacy, keyboard shortcuts and credits.' : 'Version and updates, privacy, keyboard shortcuts and credits.',
    icon: Info,
    tint: 'var(--folder-slate)',
  },
];

/** Inside Claude there is nothing to pay or to install. */
export const SECTIONS = HOSTED ? ALL.filter((s) => s.id !== 'usage' && s.id !== 'install') : ALL;

export function findSection(id: string | undefined): SectionMeta | undefined {
  return SECTIONS.find((s) => s.id === id);
}

/** How sections are grouped in the phone list (the account card sits above these). */
export const PHONE_GROUPS: SettingsSection[][] = [
  ['research', 'appearance'],
  ['usage', 'data'],
  ['install', 'about'],
];
