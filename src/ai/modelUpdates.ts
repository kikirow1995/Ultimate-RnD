/**
 * Keeps the list of models the key can use up to date without being asked: new models appear in
 * the pickers, and a chosen model that was withdrawn is pointed out before a run fails on it.
 * (The AI SDK is loaded only when the list really needs fetching.)
 */
import { go, paths } from '@/app/paths';
import { HOSTED } from '@/lib/hosted';
import { getModelInfo } from '@/lib/models';
import { getApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';

const FRESH_FOR = 3 * 24 * 60 * 60 * 1000;

function due(now: number): boolean {
  if (HOSTED || !getApiKey() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
  const age = now - getSettings().liveModelsAt;
  return age > FRESH_FOR || age < 0;
}

let checking = false;

/**
 * Fetch the list again if it is a few days old. Quiet when that fails (the old list stays), and
 * it never changes the chosen models: it says once when one of them is gone.
 */
export async function refreshModelsIfOld(now = Date.now()): Promise<void> {
  if (checking || !due(now)) return;
  checking = true;
  try {
    const before = getSettings().liveModels;
    const { refreshLiveModels } = await import('./client');
    const models = await refreshLiveModels();
    if (!models.length) return;
    const available = new Set(models.map((m) => m.id));
    const gone = [...new Set(Object.values(getSettings().defaults.models))].filter((id) => !available.has(id) && before.some((m) => m.id === id));
    if (gone.length) sayGone(gone.map((id) => getModelInfo(id).name));
  } catch {
    /* offline, or a problem with the key: the next request says so */
  } finally {
    checking = false;
  }
}

function sayGone(names: string[]): void {
  toast({
    tone: 'warning',
    title: `${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} no longer available on your key`,
    description: 'Choose another model for your research team before the next run.',
    action: { label: 'Choose', onClick: () => go(paths.settings('research')) },
    duration: 0,
  });
}
