import { useEffect, useReducer, useRef, type Dispatch } from 'react';
import type { Depth, RoleModels, SavedTemplate } from '@/types';
import { getSettings, type ResearchDefaults } from '@/stores/settings';
import { useUI, type ComposerPrefill } from '@/stores/ui';
import { applyDepth, applyPrefill, initialComposerState, prefillFromTemplate, stateFromDefaults, type ComposerState } from '../lib/request';

export type ComposerAction =
  | { type: 'patch'; patch: Partial<Omit<ComposerState, 'custom' | 'agents' | 'searchesPerAgent' | 'factCheck' | 'depth'>> }
  | { type: 'agents'; value: number }
  | { type: 'searches'; value: number }
  | { type: 'factCheck'; value: boolean }
  | { type: 'depth'; value: Depth }
  | { type: 'model'; role: keyof RoleModels | 'all'; value: string }
  | { type: 'prefill'; prefill: ComposerPrefill }
  | { type: 'template'; template: SavedTemplate }
  /** Undo: back to an earlier state, but keep the topic. */
  | { type: 'restore'; state: ComposerState }
  | { type: 'reset'; defaults: ResearchDefaults };

export function composerReducer(state: ComposerState, action: ComposerAction): ComposerState {
  switch (action.type) {
    case 'patch':
      return { ...state, ...action.patch };
    case 'agents':
      return { ...state, agents: action.value, custom: { ...state.custom, agents: true } };
    case 'searches':
      return { ...state, searchesPerAgent: action.value, custom: { ...state.custom, searches: true } };
    case 'factCheck':
      return { ...state, factCheck: action.value, custom: { ...state.custom, factCheck: true } };
    case 'depth':
      return applyDepth(state, action.value);
    case 'model':
      return action.role === 'all'
        ? { ...state, models: { lead: action.value, research: action.value, writer: action.value, utility: action.value } }
        : { ...state, models: { ...state.models, [action.role]: action.value } };
    case 'prefill':
      return applyPrefill(state, action.prefill);
    case 'template':
      return applyPrefill(state, { ...prefillFromTemplate(action.template), appendToDocId: state.appendToDocId });
    case 'restore':
      return { ...action.state, topic: state.topic };
    case 'reset': {
      const fresh = stateFromDefaults(action.defaults);
      const { topic, instructions, appendToDocId, update } = state;
      return { ...fresh, topic, instructions, appendToDocId, update, ...(update && { webSearch: true, templateId: state.templateId, depth: state.depth }) };
    }
  }
}

/**
 * Composer state, seeded from the saved defaults and any prefill waiting in the UI store.
 * The prefill is consumed (cleared) once read; a prefill set while the composer is open
 * is applied too.
 */
export function useComposer(): [ComposerState, Dispatch<ComposerAction>] {
  const [state, dispatch] = useReducer(composerReducer, undefined, () =>
    initialComposerState(getSettings().defaults, useUI.getState().composerPrefill),
  );
  const prefill = useUI((s) => s.composerPrefill);
  const consumed = useRef<ComposerPrefill | null>(useUI.getState().composerPrefill);

  useEffect(() => {
    if (!prefill) return;
    if (prefill !== consumed.current) dispatch({ type: 'prefill', prefill });
    consumed.current = null;
    useUI.getState().setComposerPrefill(null);
  }, [prefill]);

  return [state, dispatch];
}
