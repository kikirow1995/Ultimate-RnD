/**
 * Shared fakes for the research pipeline tests (a1b-*). The test files mock '@/ai/call'
 * with vi.mock; these helpers script what the mocked callClaude / callStructured return.
 */
import { vi } from 'vitest';
import { callClaude, callStructured, type CallOptions, type CallResult, type FoundSource } from '@/ai/call';
import { db } from '@/db/db';
import { emptyUsage } from '@/lib/models';
import { setApiKey } from '@/stores/apiKey';
import { useRuntime } from '@/stores/runtime';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { ResearchRequest, UsageTotals } from '@/types';

export const claude = vi.mocked(callClaude);
export const structured = vi.mocked(callStructured);
export type StructuredOptions = Parameters<typeof callStructured>[0];

export const KEY = 'sk-ant-test-a1b-0123456789abcdefghij';
export const fence = '```';

export const PAGES = {
  market: { url: 'https://stats.example.org/market-2026', title: 'Market statistics 2026' },
  outlook: { url: 'https://news.example.com/outlook', title: 'The outlook for storage' },
  review: { url: 'https://journal.example.edu/review', title: 'A systematic review' },
  agency: { url: 'https://agency.example.gov/report', title: 'Agency annual report' },
} satisfies Record<string, FoundSource>;

export function usage(): UsageTotals {
  return { ...emptyUsage(), inputTokens: 1000, outputTokens: 500, requests: 1, costUsd: 0.02 };
}

export function result(text: string, extra: Partial<CallResult> = {}): CallResult {
  return {
    text,
    content: [{ type: 'text', text }],
    citations: [],
    searchResults: [],
    stopReason: 'end_turn',
    refused: false,
    model: 'claude-opus-5-5',
    usage: usage(),
    ...extra,
  };
}

export const userText = (opts: { messages: CallOptions['messages'] }) => String(opts.messages[opts.messages.length - 1].content);

/** The agent's persona name, from the researcher prompt. */
export const agentName = (opts: CallOptions) => /<your_brief>\nName: (.+)/.exec(userText(opts))?.[1] ?? '?';

/** url → number, from the writer's <sources> list. */
export function sourceNumbers(opts: CallOptions): Map<string, number> {
  const section = /<sources>\n([\s\S]*?)\n<\/sources>/.exec(userText(opts))?.[1] ?? '';
  const map = new Map<string, number>();
  for (const line of section.split('\n')) {
    const m = /^\[(\d+)\] .*? — (https?:\/\/\S+)/.exec(line);
    if (m) map.set(m[2], Number(m[1]));
  }
  return map;
}

const location = (page: FoundSource) => ({
  type: 'web_search_result_location',
  url: page.url,
  title: page.title,
  cited_text: 'a quoted sentence',
  encrypted_index: 'idx',
});

/** A researcher answer: one search (with the handlers fired) and a cited findings report. */
export async function researcherAnswer(opts: CallOptions, pages: FoundSource[]): Promise<CallResult> {
  const name = agentName(opts);
  const query = `${name} search`;
  opts.onSearchQuery?.(query);
  opts.onSearchResults?.(pages, query);
  opts.onText?.('## Findings report\n');
  const content: Record<string, unknown>[] = [
    { type: 'server_tool_use', id: `srv_${name}`, name: 'web_search', input: { query } },
    {
      type: 'web_search_tool_result',
      tool_use_id: `srv_${name}`,
      content: pages.map((p) => ({ type: 'web_search_result', url: p.url, title: p.title, encrypted_content: 'x' })),
    },
    { type: 'text', text: '## Findings report\n\n### Key findings\n- ' },
    { type: 'text', text: `${name} found that installed capacity grew 25% in 2025.`, citations: [location(pages[0])] },
    { type: 'text', text: '\n- ' },
    { type: 'text', text: 'Pack costs fell by about a third between 2023 and 2026.', citations: [location(pages[1] ?? pages[0])] },
    { type: 'text', text: '\n\n### Open questions\n- Whether growth lasts beyond 2027, and how new grid rules will change it.' },
  ];
  return result(content.filter((b) => b.type === 'text').map((b) => String(b.text)).join(''), { content });
}

/** A plan answer with `count` agents named Alpha, Beta, Gamma… */
export function planData(count: number) {
  const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];
  return {
    title: 'Grid batteries in 2026',
    subtitle: 'Costs, growth and what comes next',
    emoji: '🔋',
    objective: 'Explain where grid batteries stand.',
    agents: names.slice(0, count).map((name) => ({
      name,
      role: `${name} role`,
      focus: `${name} focus`,
      instructions: `Research the ${name} angle.`,
      queries: [`${name} query one`, `${name} query two`],
    })),
    outline: [
      { heading: 'Market', purpose: 'Size and growth', visuals: ['chart'] },
      { heading: 'Costs', purpose: 'Cost trends', visuals: [] },
    ],
    dataWishlist: ['GWh installed per year'],
  };
}

export function chartJson(source: string): string {
  return JSON.stringify({
    type: 'line',
    title: 'Installed capacity',
    unit: 'GWh',
    x: ['2023', '2024', '2025'],
    series: [{ name: 'Capacity', data: [10, 14, 18] }],
    source,
  });
}

export function baseRequest(over: Partial<ResearchRequest> = {}): ResearchRequest {
  return {
    topic: 'Grid-scale batteries',
    templateId: 'auto',
    depth: 'standard',
    agents: 2,
    models: { lead: 'claude-opus-5-5', research: 'claude-sonnet-5-5', writer: 'claude-opus-5-5', utility: 'claude-haiku-5-5' },
    effort: 'high',
    webSearch: true,
    webFetch: false,
    searchesPerAgent: 4,
    factCheck: false,
    destination: { mode: 'auto' },
    ...over,
  };
}

/** Fresh database, settings, stores and API key for each test. */
export async function resetWorld(): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()));
  setApiKey(KEY);
  getSettings().set({ autoResume: false, keepAwake: true, notifyOnComplete: true, showThinking: true });
  useRuntime.setState({ jobs: {} });
  useUI.setState({ toasts: [] });
}

export const toastTitles = () => useUI.getState().toasts.map((t) => t.title);

/** Resolve when `check` passes (polling), or fail after `ms`. */
export async function until(check: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for a condition');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** A promise that never resolves but rejects with an AbortError when `signal` aborts. */
export function hangUntilAborted(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('The request was cancelled.', 'AbortError')), { once: true });
  });
}
