/**
 * Commands offered by the ⌘K palette, and the matcher that finds them as you type
 * ("theme", "trash", "imp" → Import files).
 */
import {
  Activity,
  FileDown,
  FlaskConical,
  KeyRound,
  LibraryBig,
  Moon,
  NotebookPen,
  Palette,
  Settings2,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Trash2,
  WalletCards,
  DatabaseBackup,
  House,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';
import { go, paths } from '@/app/paths';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { ROOT_ID } from '@/types';
import { tokensOf, fold } from './core/terms';
import type { TextRange } from './core/snippet';
import { HOSTED } from '@/lib/hosted';

export type ActionSection = 'create' | 'go' | 'app';

export interface PaletteAction {
  id: string;
  label: string;
  icon: LucideIcon;
  section: ActionSection;
  /** Extra words people might type for this command. */
  keywords: string;
  /** Shortcut hint shown at the right. */
  shortcut?: string;
  /** Only offered when it matches what was typed (keeps the empty palette short). */
  searchOnly?: boolean;
  run: () => void | Promise<void>;
}

function fail(title: string, err: unknown) {
  toast({ title, description: err instanceof Error ? err.message : 'Please try again.', tone: 'danger' });
}

/** Library dialogs load with the library module; import it on demand. */
const library = () => import('@/features/library/sheets');

export interface ActionContext {
  theme: 'dark' | 'light';
  installed: boolean;
}

export function paletteActions({ theme, installed }: ActionContext): PaletteAction[] {
  const next = theme === 'dark' ? 'light' : 'dark';
  const actions: PaletteAction[] = [
    { id: 'new-research', label: 'New research', icon: Sparkles, section: 'create', keywords: 'start ask claude topic report agents', shortcut: 'N', run: () => go(paths.newResearch) },
    {
      id: 'new-note',
      label: 'New note',
      icon: NotebookPen,
      section: 'create',
      keywords: 'write blank document text',
      run: async () => {
        try {
          await (await library()).createNote(ROOT_ID);
        } catch (err) {
          fail('Couldn’t create the note', err);
        }
      },
    },
    {
      id: 'import',
      label: 'Import files',
      icon: FileDown,
      section: 'create',
      keywords: 'upload pdf word markdown docx add',
      run: () => library().then((m) => m.openImporter()).catch((err: unknown) => fail('Couldn’t open the importer', err)),
    },
    {
      id: 'organise',
      label: 'Organise library',
      icon: WandSparkles,
      section: 'create',
      keywords: 'organize tidy sort clean folders ai',
      run: () => library().then((m) => m.openOrganizer()).catch((err: unknown) => fail('Couldn’t open the organiser', err)),
    },
    { id: 'go-home', label: 'Home', icon: House, section: 'go', keywords: 'start dashboard today', run: () => go(paths.home) },
    { id: 'go-library', label: 'Library', icon: LibraryBig, section: 'go', keywords: 'folders documents all files', run: () => go(paths.library()) },
    { id: 'go-activity', label: 'Activity', icon: Activity, section: 'go', keywords: 'jobs runs running research progress', run: () => go(paths.activity) },
    { id: 'go-favorites', label: 'Favourites', icon: Star, section: 'go', keywords: 'favorites starred stars', run: () => go(paths.favorites) },
    { id: 'go-trash', label: 'Bin', icon: Trash2, section: 'go', keywords: 'deleted trash restore recycle', run: () => go(paths.trash) },
    { id: 'go-settings', label: 'Settings', icon: Settings2, section: 'go', keywords: 'preferences options', run: () => go(paths.settings()) },
    { id: 'go-account', label: HOSTED ? 'Your Claude plan' : 'Claude account and API key', icon: KeyRound, section: 'go', keywords: HOSTED ? 'connect login models limits account' : 'connect key login models', searchOnly: true, run: () => go(paths.settings('account')) },
    { id: 'go-usage', label: 'Usage and costs', icon: WalletCards, section: 'go', keywords: 'spend money budget tokens billing', searchOnly: true, run: () => go(paths.settings('usage')) },
    { id: 'go-appearance', label: 'Appearance', icon: Palette, section: 'go', keywords: 'accent colour color font reading size', searchOnly: true, run: () => go(paths.settings('appearance')) },
    { id: 'go-data', label: 'Backup and restore', icon: DatabaseBackup, section: 'go', keywords: 'export data storage', searchOnly: true, run: () => go(paths.settings('data')) },
    {
      id: 'theme',
      label: next === 'light' ? 'Switch to light theme' : 'Switch to dark theme',
      icon: next === 'light' ? Sun : Moon,
      section: 'app',
      keywords: 'theme dark light mode appearance night day',
      run: () => useSettings.getState().set({ theme: next }),
    },
    {
      id: 'sample',
      label: 'See a sample document',
      icon: FlaskConical,
      section: 'app',
      keywords: 'example demo add sample',
      run: () =>
        import('@/features/settings/sample')
          .then((m) => m.openOrAddSample())
          .then(({ doc }) => go(paths.doc(doc.id)))
          .catch((err: unknown) => fail('Couldn’t open the sample', err)),
    },
  ];
  if (HOSTED) return actions.filter((a) => a.id !== 'go-usage');
  if (!installed)
    actions.push({
      id: 'install',
      label: 'Add to Home Screen',
      icon: Smartphone,
      section: 'app',
      keywords: 'install app pwa phone desktop',
      run: () => import('@/pwa/install').then((m) => m.openInstallSheet()),
    });
  return actions;
}

export interface ActionMatch {
  action: PaletteAction;
  /** Highlight ranges in the label. */
  ranges: TextRange[];
  score: number;
}

/**
 * Actions where every typed word starts a word of the label or keywords. Label matches
 * rank above keyword matches; earlier words rank higher.
 */
export function matchActions(query: string, actions: PaletteAction[], limit = 4): ActionMatch[] {
  const words = tokensOf(query).map((t) => fold(t.text));
  if (!words.length) return [];
  const out: ActionMatch[] = [];
  for (const action of actions) {
    const label = tokensOf(action.label);
    const labelWords = label.map((t) => fold(t.text));
    const extra = tokensOf(action.keywords).map((t) => fold(t.text));
    let score = 0;
    const ranges: TextRange[] = [];
    let ok = true;
    for (const w of words) {
      const li = labelWords.findIndex((lw) => lw.startsWith(w));
      if (li >= 0) {
        score += 3 - Math.min(2, li * 0.5) + (labelWords[li] === w ? 1 : 0);
        ranges.push([label[li].start, label[li].start + Math.min(w.length, label[li].text.length)]);
      } else if (extra.some((k) => k.startsWith(w))) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) out.push({ action, ranges: ranges.sort((a, b) => a[0] - b[0]), score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
