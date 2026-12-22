/** "Go deeper" and "Bring up to date": the research request built from the user's defaults, and a one-line team summary. */
import type { Doc, ID, ResearchRequest } from '@/types';
import type { ResearchDefaults } from '@/stores/settings';
import { EFFORT_INFO, effortFor, estimateResearchCost, getModelInfo, type ModelInfo } from '@/lib/models';
import { researchedAt } from '@/lib/updating';
import { formatDate, formatUsd } from '@/lib/utils';

/** A follow-up run on `docId` with the saved research defaults. */
export function buildDeepenRequest(docId: ID, question: string, defaults: ResearchDefaults, researchModel: ModelInfo): ResearchRequest {
  return {
    topic: question.trim().replace(/\s+/g, ' '),
    templateId: defaults.templateId,
    depth: defaults.depth,
    agents: defaults.agents,
    models: { ...defaults.models },
    effort: effortFor(researchModel, defaults.effort) ?? defaults.effort,
    webSearch: defaults.webSearch,
    webFetch: defaults.webFetch,
    searchesPerAgent: defaults.searchesPerAgent,
    factCheck: defaults.factCheck,
    // The runner files follow-ups next to the document; this is only a placeholder.
    destination: { mode: 'auto' },
    append: { docId },
  };
}

/**
 * An update of `doc`: its own subject, template and depth, researched again. When its text can't
 * be rewritten, a follow-up asks what has changed instead.
 */
export function buildUpdateRequest(doc: Doc, focus: string, defaults: ResearchDefaults, researchModel: ModelInfo, rewrite: boolean): ResearchRequest {
  const topic = rewrite ? doc.meta?.topic?.trim() || doc.title : `What has changed since ${formatDate(researchedAt(doc))}?`;
  return {
    ...buildDeepenRequest(doc.id, topic, defaults, researchModel),
    instructions: focus.trim() || undefined,
    // Without the web there is nothing newer to find.
    webSearch: true,
    ...(rewrite && {
      templateId: doc.meta?.templateId ?? defaults.templateId,
      depth: doc.meta?.depth ?? defaults.depth,
      append: { docId: doc.id, mode: 'update' as const },
    }),
  };
}

const shortName = (id: string) => getModelInfo(id).name.replace(/^Claude\s+/i, '');

export interface TeamSummary {
  agents: string;
  models: string;
  effort: string;
  cost: string;
}

/** "4 agents", "Opus 5.6", "High effort", "$0.70–$2.10" for the saved defaults. */
export function teamSummary(defaults: ResearchDefaults): TeamSummary {
  const ids = new Set(Object.values(defaults.models));
  const est = estimateResearchCost({
    models: defaults.models,
    agents: defaults.agents,
    searchesPerAgent: defaults.webSearch ? defaults.searchesPerAgent : 0,
    depth: defaults.depth,
    effort: defaults.effort,
    factCheck: defaults.factCheck,
  });
  return {
    agents: `${defaults.agents} ${defaults.agents === 1 ? 'agent' : 'agents'}`,
    models: ids.size === 1 ? shortName(defaults.models.research) : `${shortName(defaults.models.research)} + more`,
    effort: `${EFFORT_INFO[defaults.effort].label} effort`,
    cost: `${formatUsd(est.low)}–${formatUsd(est.high)}`,
  };
}
