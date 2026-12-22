/**
 * The composer's state and the pure rules around it: starting from the user's defaults,
 * applying a prefill, depth presets that respect hand-tuned values, instruction chips,
 * validation and building the final ResearchRequest.
 */
import {
  ROOT_ID,
  type Depth,
  type Destination,
  type Doc,
  type Effort,
  type Folder,
  type ID,
  type Job,
  type JobPhase,
  type ResearchRequest,
  type ResearchTeam,
  type RoleModels,
  type SavedTemplate,
} from '@/types';
import { DEPTH_PRESETS, type ResearchDefaults } from '@/stores/settings';
import type { ComposerPrefill } from '@/stores/ui';
import { effortFor, type ModelInfo } from '@/lib/models';
import { getTemplate } from '@/lib/templates';
import { clamp } from '@/lib/utils';

export const MIN_AGENTS = 1;
export const MAX_AGENTS = 12;
export const MIN_SEARCHES = 1;
export const MAX_SEARCHES = 20;

export interface ComposerState {
  topic: string;
  instructions: string;
  templateId: string;
  depth: Depth;
  agents: number;
  searchesPerAgent: number;
  factCheck: boolean;
  models: RoleModels;
  effort: Effort;
  webSearch: boolean;
  webFetch: boolean;
  destination: Destination;
  /** "Go deeper": add new sections to this document instead of creating one. */
  appendToDocId?: ID;
  /** "Bring up to date": rewrite that document with what has changed, instead of adding to it. */
  update?: boolean;
  /** Values the user tuned by hand; changing the depth leaves them alone. */
  custom: { agents: boolean; searches: boolean; factCheck: boolean };
}

/** The team's part of the state. What differs from the depth's preset counts as tuned by hand. */
function teamState(depth: Depth, team: ResearchTeam) {
  const preset = DEPTH_PRESETS[depth];
  const agents = clamp(Math.round(team.agents), MIN_AGENTS, MAX_AGENTS);
  const searchesPerAgent = clamp(Math.round(team.searchesPerAgent), MIN_SEARCHES, MAX_SEARCHES);
  return {
    agents,
    searchesPerAgent,
    factCheck: team.factCheck,
    models: { ...team.models },
    effort: team.effort,
    webSearch: team.webSearch,
    webFetch: team.webFetch,
    custom: {
      agents: agents !== preset.agents,
      searches: searchesPerAgent !== preset.searches,
      factCheck: team.factCheck !== preset.factCheck,
    },
  } satisfies Partial<ComposerState>;
}

/** Composer state from the saved research defaults. */
export function stateFromDefaults(d: ResearchDefaults): ComposerState {
  return {
    topic: '',
    instructions: '',
    templateId: getTemplate(d.templateId).id,
    depth: d.depth,
    destination: d.autoFile ? { mode: 'auto' } : { mode: 'folder', folderId: ROOT_ID },
    ...teamState(d.depth, d),
  };
}

/** Switch depth, applying its preset to every value the user has not tuned by hand. */
export function applyDepth(state: ComposerState, depth: Depth): ComposerState {
  const p = DEPTH_PRESETS[depth];
  return {
    ...state,
    depth,
    agents: state.custom.agents ? state.agents : p.agents,
    searchesPerAgent: state.custom.searches ? state.searchesPerAgent : p.searches,
    factCheck: state.custom.factCheck ? state.factCheck : p.factCheck,
  };
}

/**
 * Apply a prefill handed over from elsewhere in the app. Provided fields win; a prefill
 * always says whether this is a "go deeper" run (no appendToDocId = a new document).
 */
export function applyPrefill(state: ComposerState, prefill: ComposerPrefill | null | undefined): ComposerState {
  if (!prefill) return state;
  let next: ComposerState = {
    ...state,
    topic: prefill.topic ?? state.topic,
    instructions: prefill.instructions ?? state.instructions,
    templateId: prefill.templateId ? getTemplate(prefill.templateId).id : state.templateId,
    destination: prefill.destination ?? state.destination,
    appendToDocId: prefill.appendToDocId,
    update: (prefill.appendToDocId && prefill.update) || undefined,
  };
  if (prefill.depth && prefill.depth !== next.depth) next = applyDepth(next, prefill.depth);
  if (prefill.team) next = { ...next, ...teamState(next.depth, prefill.team) };
  // An update is all about looking things up.
  if (next.update) next.webSearch = true;
  return next;
}

export function initialComposerState(defaults: ResearchDefaults, prefill?: ComposerPrefill | null): ComposerState {
  return applyPrefill(stateFromDefaults(defaults), prefill);
}

/* ───────────── Instruction chips ───────────── */

export interface InstructionChip {
  label: string;
  /** Sentence appended to (or removed from) the instructions. */
  text: string;
}

export const INSTRUCTION_CHIPS: InstructionChip[] = [
  { label: 'For a beginner', text: 'Write for a beginner and explain any jargon in plain English.' },
  { label: 'Executive summary first', text: 'Start with a short executive summary.' },
  { label: 'Include costs', text: 'Include costs and prices wherever they are relevant.' },
  { label: 'Compare the options', text: 'Compare the main options side by side.' },
  { label: 'Step-by-step plan', text: 'End with a step-by-step action plan.' },
  { label: 'UK focus', text: 'Focus on the UK.' },
  { label: 'Recent sources', text: 'Prefer sources from the last two years.' },
  { label: 'Lots of charts', text: 'Use charts and tables wherever the data allows.' },
];

export function hasInstruction(current: string, sentence: string): boolean {
  return current.includes(sentence);
}

/** Append the sentence, or remove it if it is already there. */
export function toggleInstruction(current: string, sentence: string): string {
  if (hasInstruction(current, sentence)) {
    return current
      .replace(sentence, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const base = current.trimEnd();
  if (!base) return sentence;
  const sep = /[.!?]$/.test(base) ? ' ' : '. ';
  return `${base}${sep}${sentence}`;
}

/* ───────────── Validation and the final request ───────────── */

export interface ComposerErrors {
  topic?: string;
  destination?: string;
}

export function validateComposer(state: ComposerState, folders?: Pick<Folder, 'id'>[]): ComposerErrors {
  const errors: ComposerErrors = {};
  const topic = state.topic.trim();
  if (!topic) errors.topic = 'Tell the team what to research.';
  else if (topic.length < 3) errors.topic = 'Add a few more words so the team knows what to look for.';
  const dest = state.destination;
  if (!state.appendToDocId) {
    if (dest.mode === 'new-folder' && !dest.name.trim()) errors.destination = 'Give the new folder a name.';
    const exists = (id: ID) => id === ROOT_ID || !folders || folders.some((f) => f.id === id);
    if (dest.mode === 'folder' && !exists(dest.folderId)) errors.destination = 'That folder no longer exists. Choose another one.';
    if (dest.mode === 'new-folder' && !exists(dest.parentId)) errors.destination = 'The parent folder no longer exists. Choose another one.';
  }
  return errors;
}

export const hasErrors = (e: ComposerErrors): boolean => Object.values(e).some(Boolean);

/** The effort actually used by the research model (clamped to what it supports). */
export function effectiveEffort(effort: Effort, researchModel: ModelInfo): Effort {
  return effortFor(researchModel, effort) ?? effort;
}

export function buildResearchRequest(state: ComposerState, researchModel: ModelInfo): ResearchRequest {
  const dest = state.destination;
  const destination: Destination = dest.mode === 'new-folder' ? { ...dest, name: dest.name.trim() } : dest;
  const request: ResearchRequest = {
    topic: state.topic.trim().replace(/\s+/g, ' '),
    instructions: state.instructions.trim() || undefined,
    templateId: getTemplate(state.templateId).id,
    depth: state.depth,
    agents: clamp(Math.round(state.agents), MIN_AGENTS, MAX_AGENTS),
    models: { ...state.models },
    effort: effectiveEffort(state.effort, researchModel),
    webSearch: state.webSearch,
    webFetch: state.webFetch,
    searchesPerAgent: clamp(Math.round(state.searchesPerAgent), MIN_SEARCHES, MAX_SEARCHES),
    factCheck: state.factCheck,
    destination,
  };
  if (state.appendToDocId) request.append = { docId: state.appendToDocId, ...(state.update && { mode: 'update' as const }) };
  return request;
}

/** What "Save as my defaults" stores. */
export function defaultsFromState(state: ComposerState): ResearchDefaults {
  return {
    models: { ...state.models },
    effort: state.effort,
    depth: state.depth,
    agents: state.agents,
    webSearch: state.webSearch,
    webFetch: state.webFetch,
    searchesPerAgent: state.searchesPerAgent,
    factCheck: state.factCheck,
    templateId: state.templateId,
    autoFile: state.destination.mode === 'auto',
  };
}

const teamOf = (t: ResearchTeam): ResearchTeam => ({
  agents: t.agents,
  models: { ...t.models },
  effort: t.effort,
  webSearch: t.webSearch,
  webFetch: t.webFetch,
  searchesPerAgent: t.searchesPerAgent,
  factCheck: t.factCheck,
});

/** Hand everything in the composer back as a prefill (e.g. before leaving to connect a key). */
export function prefillFromState(state: ComposerState): ComposerPrefill {
  return {
    topic: state.topic,
    instructions: state.instructions,
    templateId: state.templateId,
    depth: state.depth,
    destination: state.destination,
    appendToDocId: state.appendToDocId,
    update: state.update,
    team: teamOf(state),
  };
}

/** An earlier run's request as a prefill, to change something and run it again with the same team. */
export function prefillFromRequest(r: ResearchRequest): ComposerPrefill {
  return {
    topic: r.topic,
    instructions: r.instructions,
    templateId: r.templateId,
    depth: r.depth,
    destination: r.destination,
    appendToDocId: r.append?.docId,
    update: r.append?.mode === 'update' || undefined,
    team: teamOf(r),
  };
}

/* ───────────── Which models a run needs ───────────── */

/** Who does each part of a run. */
const PHASE_ROLE: Record<JobPhase, keyof RoleModels> = { plan: 'lead', research: 'research', write: 'writer', review: 'writer', finalize: 'utility' };

/** The model doing the work in the phase a run is in (or stopped in). */
export const modelInPhase = (job: Pick<Job, 'phase' | 'request'>): string => job.request.models[PHASE_ROLE[job.phase ?? 'plan']];

/** The run's models with every job of the model it stopped on given to `to`. */
export function swapModel(job: Pick<Job, 'phase' | 'request'>, to: string): RoleModels {
  const { models } = job.request;
  const from = modelInPhase(job);
  const swap = (id: string) => (id === from ? to : id);
  return { lead: swap(models.lead), research: swap(models.research), writer: swap(models.writer), utility: swap(models.utility) };
}

/* ───────────── Saved templates and documents as a starting point ───────────── */

/** What "Save as template" stores: everything but the topic. */
export function templateFromState(state: ComposerState, name: string): Omit<SavedTemplate, 'id'> {
  return {
    name: name.trim().slice(0, 60),
    templateId: getTemplate(state.templateId).id,
    instructions: state.instructions.trim(),
    depth: state.depth,
    team: teamOf(state),
    destination: state.destination,
  };
}

/** Start from a saved template. The topic stays whatever it is. */
export function prefillFromTemplate({ templateId, instructions, depth, team, destination }: SavedTemplate): ComposerPrefill {
  return { templateId, instructions, depth, team, destination };
}

/** Is the composer set up exactly as this template says? */
export function matchesTemplate(state: ComposerState, saved: SavedTemplate): boolean {
  const { name: _name, ...mine } = templateFromState(state, saved.name);
  const { id: _id, name: _theirs, ...theirs } = saved;
  void [_name, _id, _theirs];
  return fingerprintOf(mine) === fingerprintOf(theirs);
}

/** The same text for equal set-ups, whatever order their fields are in. */
const fingerprintOf = (v: unknown): string =>
  JSON.stringify(v, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  );

/** "New research like this": the way a document was made, in the same folder, ready for another topic. */
export function prefillFromDoc(doc: Pick<Doc, 'folderId' | 'meta' | 'title'>, defaults: ResearchDefaults): ComposerPrefill {
  const m = doc.meta ?? {};
  const depth = m.depth ?? defaults.depth;
  const preset = DEPTH_PRESETS[depth];
  return {
    topic: m.topic?.trim() || doc.title,
    instructions: m.instructions,
    templateId: m.templateId,
    depth,
    destination: { mode: 'folder', folderId: doc.folderId },
    team: {
      agents: m.agents ?? preset.agents,
      models: m.models ?? defaults.models,
      effort: m.effort ?? defaults.effort,
      webSearch: m.webSearch ?? defaults.webSearch,
      webFetch: defaults.webFetch,
      searchesPerAgent: preset.searches,
      factCheck: preset.factCheck,
    },
  };
}
