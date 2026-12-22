import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui';
import { db } from '@/db/db';
import { useFolders } from '@/db/hooks';
import { go, paths } from '@/app/paths';
import { getApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import { useModelInfo } from '@/lib/modelsLive';
import { useHotkeys } from '@/lib/hooks';
import { haptic } from '@/pwa/system';
import { launchResearch } from './actions';
import { useComposer } from './composer/useComposer';
import { InstructionsField, TopicField } from './composer/TopicFields';
import { DepthPicker, TemplatePicker } from './composer/ShapePickers';
import { TeamSection } from './composer/TeamSection';
import { DestinationPicker } from './composer/DestinationPicker';
import { ActionBar, ComposerTopBar, DeepenBanner } from './composer/ComposerChrome';
import { NoKeySheet } from './ui/NoKeySheet';
import { buildResearchRequest, defaultsFromState, effectiveEffort, hasErrors, prefillFromState, validateComposer } from './lib/request';
import { estimateCost, estimateDuration, formatCostRange, formatMinutesRange } from './lib/estimate';

const close = () => {
  if (history.length > 1) history.back();
  else go(paths.home);
};

/** The research composer (/new). Reads and clears useUI().composerPrefill on mount. */
export function NewResearchPage() {
  // Read before the prefill is used up.
  const [focusModels] = useState(() => useUI.getState().composerPrefill?.focus === 'models');
  const [state, dispatch] = useComposer();
  const folders = useFolders();
  const researchModel = useModelInfo(state.models.research);
  const maxParallel = useSettings((s) => s.maxParallel);
  const [showErrors, setShowErrors] = useState(false);
  const [starting, setStarting] = useState(false);
  const [noKey, setNoKey] = useState(false);
  const topicRef = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(true);
  const deepen = !!state.appendToDocId;

  useEffect(() => {
    mounted.current = true;
    if (!focusModels && window.matchMedia('(min-width: 1024px)').matches) topicRef.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
    };
  }, [focusModels]);

  // A "go deeper" target that has since been deleted falls back to a new document.
  useEffect(() => {
    const id = state.appendToDocId;
    if (!id) return;
    let live = true;
    void db.docs.get(id).then((doc) => {
      if (!live || (doc && !doc.deletedAt)) return;
      dispatch({ type: 'patch', patch: { appendToDocId: undefined } });
      toast({ title: 'That document is no longer here', description: 'This research will create a new document instead.' });
    });
    return () => {
      live = false;
    };
  }, [state.appendToDocId, dispatch]);

  const errors = validateComposer(state, folders);
  const shown = showErrors ? errors : {};

  const effort = effectiveEffort(state.effort, researchModel);
  const { models, agents, searchesPerAgent, webSearch, webFetch, depth, factCheck } = state;
  const estimate = useMemo(() => {
    const input = { models, agents, searchesPerAgent, webSearch, webFetch, depth, effort, factCheck };
    return { cost: formatCostRange(estimateCost(input)), time: formatMinutesRange(estimateDuration(input, maxParallel)) };
  }, [models, agents, searchesPerAgent, webSearch, webFetch, depth, effort, factCheck, maxParallel]);

  const start = () => {
    if (starting) return;
    if (hasErrors(errors)) {
      setShowErrors(true);
      haptic([10, 40, 10]);
      if (errors.topic) topicRef.current?.focus();
      else document.getElementById('destination')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!getApiKey()) {
      setNoKey(true);
      return;
    }
    setStarting(true);
    // Synchronous up to here: launchResearch asks for notification permission first.
    void launchResearch(buildResearchRequest(state, researchModel)).then((res) => {
      if (res.ok) {
        if (mounted.current) go(paths.job(res.jobId), { replace: true });
        else toast({ title: 'Research started', tone: 'accent', action: { label: 'Watch', onClick: () => go(paths.job(res.jobId)) } });
        return;
      }
      if (!mounted.current) return;
      setStarting(false);
      if (res.reason === 'no-key') setNoKey(true);
    });
  };

  useHotkeys({ 'mod+enter': start });

  const saveDefaults = () => {
    useSettings.getState().setDefaults(defaultsFromState(state));
    toast({ title: 'Saved as your defaults', description: 'New research will start with these settings.', tone: 'success' });
  };
  const resetDefaults = () => {
    dispatch({ type: 'reset', defaults: getSettings().defaults });
    toast({ title: 'Back to your defaults' });
  };
  const connect = () => {
    setNoKey(false);
    go(paths.settings('account'));
    useUI.getState().setComposerPrefill(prefillFromState(state));
  };

  return (
    <div className="min-h-dvh">
      <ComposerTopBar title={deepen ? 'Go deeper' : 'New research'} onClose={close} onSaveDefaults={saveDefaults} onResetDefaults={resetDefaults} />

      <div className="mx-auto max-w-[760px] px-4 pt-3 pb-[calc(var(--safe-bottom)+136px)] sm:px-6 sm:pt-8">
        {state.appendToDocId && <DeepenBanner docId={state.appendToDocId} onExit={() => dispatch({ type: 'patch', patch: { appendToDocId: undefined } })} />}

        <TopicField
          value={state.topic}
          onChange={(topic) => dispatch({ type: 'patch', patch: { topic } })}
          error={shown.topic}
          deepen={deepen}
          templateId={state.templateId}
          inputRef={topicRef}
        />

        <div className="mt-11 flex flex-col gap-12">
          <InstructionsField value={state.instructions} onChange={(instructions) => dispatch({ type: 'patch', patch: { instructions } })} />
          {!deepen && <TemplatePicker value={state.templateId} onChange={(templateId) => dispatch({ type: 'patch', patch: { templateId } })} />}
          <DepthPicker value={state.depth} onChange={(d) => dispatch({ type: 'depth', value: d })} />
          <TeamSection state={state} dispatch={dispatch} focusModels={focusModels} />
          {!deepen && (
            <DestinationPicker
              value={state.destination}
              onChange={(destination) => dispatch({ type: 'patch', patch: { destination } })}
              error={shown.destination}
            />
          )}
          <div className="-mt-4 flex flex-wrap items-center justify-center gap-1 border-t border-line pt-5">
            <Button variant="ghost" size="sm" icon={Save} onClick={saveDefaults}>
              Save as my defaults
            </Button>
            <Button variant="ghost" size="sm" icon={RotateCcw} onClick={resetDefaults}>
              Reset to my defaults
            </Button>
          </div>
        </div>
      </div>

      <ActionBar cost={estimate.cost} time={estimate.time} label={deepen ? 'Go deeper' : 'Start research'} starting={starting} onStart={start} />
      <NoKeySheet open={noKey} onClose={() => setNoKey(false)} onConnect={connect} />
    </div>
  );
}
