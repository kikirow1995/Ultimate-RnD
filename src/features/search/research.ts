/**
 * "Research this with Claude" from search: open the composer with the topic, or start a
 * run straight away with the saved defaults (⌘/Ctrl+Enter in the palette).
 */
import { go, paths } from '@/app/paths';
import { CONNECT_COPY, isConnected } from '@/stores/connection';
import { getSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import { HOSTED } from '@/lib/hosted';
import { liveModelInfo } from '@/lib/modelsLive';
import { launchResearch } from '@/features/research/actions';
import { buildResearchRequest, initialComposerState } from '@/features/research/lib/request';
import { addRecentSearch } from './recent';

/** Shortest topic the composer accepts. */
export const MIN_TOPIC_LENGTH = 3;

/** Open the research composer with `topic` filled in. */
export function openComposerWith(topic: string): void {
  const t = topic.trim();
  if (t) addRecentSearch(t);
  useUI.getState().setComposerPrefill({ topic: t || undefined });
  go(paths.newResearch);
}

/**
 * Start researching `topic` now with the default team. Without a key (or a usable topic)
 * it opens the composer instead, so nothing typed is lost. Call it straight from the key or
 * click handler: starting asks for notification permission, which needs the gesture.
 */
export function researchNow(topic: string): void {
  const t = topic.trim();
  if (t.length < MIN_TOPIC_LENGTH) {
    openComposerWith(t);
    return;
  }
  if (!isConnected()) {
    openComposerWith(t);
    toast({
      title: HOSTED ? CONNECT_COPY.title : 'Connect Claude to start research',
      description: 'Your topic is waiting in the composer.',
      tone: 'warning',
      action: { label: HOSTED ? CONNECT_COPY.action : 'Connect', onClick: () => go(paths.settings('account')) },
    });
    return;
  }
  addRecentSearch(t);
  const defaults = getSettings().defaults;
  const request = buildResearchRequest(initialComposerState(defaults, { topic: t }), liveModelInfo(defaults.models.research));
  void launchResearch(request).then((res) => {
    if (res.ok) go(paths.job(res.jobId));
    else if (res.reason === 'no-key') openComposerWith(t);
  });
}
