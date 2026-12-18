/**
 * Maps each rich-block language to its (lazily loaded) component. Heavy blocks such as
 * charts (ECharts) and diagrams (Mermaid) load only when a document uses them.
 * Each component receives BlockProps<lang> (see ./types.ts).
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { BlockLang } from '../spec';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyBlock = ComponentType<any>;

const load = (fn: () => Promise<AnyBlock>): LazyExoticComponent<AnyBlock> => lazy(() => fn().then((c) => ({ default: c })));

export const BLOCK_COMPONENTS: Record<BlockLang, LazyExoticComponent<AnyBlock>> = {
  chart: load(() => import('./ChartBlock').then((m) => m.ChartBlock)),
  datatable: load(() => import('./DatatableBlock').then((m) => m.DatatableBlock)),
  stats: load(() => import('./StatsBlock').then((m) => m.StatsBlock)),
  timeline: load(() => import('./TimelineBlock').then((m) => m.TimelineBlock)),
  mermaid: load(() => import('./MermaidBlock').then((m) => m.MermaidBlock)),
  scorecard: load(() => import('./ScorecardBlock').then((m) => m.ScorecardBlock)),
  proscons: load(() => import('./ProsConsBlock').then((m) => m.ProsConsBlock)),
  faq: load(() => import('./FaqBlock').then((m) => m.FaqBlock)),
  calculator: load(() => import('./CalculatorBlock').then((m) => m.CalculatorBlock)),
  flashcards: load(() => import('./FlashcardsBlock').then((m) => m.FlashcardsBlock)),
  quiz: load(() => import('./QuizBlock').then((m) => m.QuizBlock)),
};

/** Human names, for placeholders and error states. */
export const BLOCK_NAMES: Record<BlockLang, string> = {
  chart: 'Chart',
  datatable: 'Data table',
  stats: 'Key figures',
  timeline: 'Timeline',
  mermaid: 'Diagram',
  scorecard: 'Scorecard',
  proscons: 'Pros and cons',
  faq: 'FAQ',
  calculator: 'Calculator',
  flashcards: 'Flashcards',
  quiz: 'Quiz',
};
