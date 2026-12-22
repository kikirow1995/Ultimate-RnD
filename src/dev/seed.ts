/**
 * DEV ONLY. Demo data for manual testing and screenshots:
 *   window.__urnd.seed()   → library with nested folders, documents (incl. every block type),
 *                            research jobs in several states and 60 days of usage.
 *   window.__urnd.reset()  → wipe the database and settings.
 *   window.__urnd.live(id) → simulate live streaming state for a running job.
 * The block-gallery document uses illustrative numbers and says so.
 */
import { db } from '@/db/db';
import { createDoc, ensureFolderPath } from '@/db/repo';
import { useSettings } from '@/stores/settings';
import { runtime } from '@/stores/runtime';
import { SAMPLE_DOC } from '@/lib/sample';
import { emptyUsage, usageFromApi } from '@/lib/models';
import type { AgentState, Doc, Job, ResearchPlan, ResearchRequest, Source, UsageRecord } from '@/types';
import { ROOT_ID } from '@/types';

const DAY = 86_400_000;
const fence = '```';

const GALLERY_SOURCES: Source[] = Array.from({ length: 8 }, (_, i) => ({
  n: i + 1,
  url: `https://example.com/source-${i + 1}`,
  title: `Example source ${i + 1}`,
  site: 'example.com',
  snippet: 'Illustrative source used by the block gallery.',
  cited: true,
}));

const GALLERY = `> [!CAUTION]
> Block gallery for development: the numbers are illustrative and the sources are placeholders.

## Category charts

${fence}chart
{"type":"bar","title":"Bar chart","unit":"%","x":["Alpha","Beta","Gamma","Delta"],"series":[{"name":"2024","data":[42,35,18,5]},{"name":"2025","data":[38,37,20,5]}],"source":"Example [1]"}
${fence}

${fence}chart
{"type":"horizontalBar","title":"Horizontal bar with long labels","x":["A very long category label","Another long label","Short","Medium length label","Fifth item"],"series":[{"name":"Score","data":[88,74,63,51,22]}],"highlight":"Short","source":"Example [2]"}
${fence}

${fence}chart
{"type":"stackedBar","title":"Stacked bar","unit":"GW","x":["2021","2022","2023","2024"],"series":[{"name":"Solar","data":[140,190,350,450]},{"name":"Wind","data":[90,75,115,120]},{"name":"Hydro","data":[25,22,20,18]}]}
${fence}

${fence}chart
{"type":"area","title":"Area chart","valuePrefix":"$","unit":"bn","smooth":true,"x":["Q1","Q2","Q3","Q4","Q1","Q2"],"series":[{"name":"Revenue","data":[1.2,1.5,1.9,2.4,2.8,3.3]}],"note":"Last two quarters are forecasts."}
${fence}

${fence}chart
{"type":"stackedArea","title":"Stacked area","unit":"%","x":["2019","2020","2021","2022","2023"],"series":[{"name":"Mobile","data":[52,55,58,60,62]},{"name":"Desktop","data":[44,41,38,36,34]},{"name":"Tablet","data":[4,4,4,4,4]}]}
${fence}

## Parts of a whole

${fence}chart
{"type":"pie","title":"Pie chart","unit":"%","data":[{"name":"North","value":45},{"name":"South","value":30},{"name":"East","value":15},{"name":"West","value":10}]}
${fence}

${fence}chart
{"type":"funnel","title":"Funnel","data":[{"name":"Visitors","value":10000},{"name":"Sign-ups","value":2400},{"name":"Active","value":1100},{"name":"Paying","value":310}]}
${fence}

${fence}chart
{"type":"treemap","title":"Treemap","valuePrefix":"$","unit":"bn","data":[{"name":"Hardware","value":60,"children":[{"name":"Phones","value":35},{"name":"PCs","value":25}]},{"name":"Software","value":45},{"name":"Services","value":30}]}
${fence}

## Relationships and profiles

${fence}chart
{"type":"scatter","title":"Scatter","xLabel":"Price ($)","yLabel":"Rating","series":[{"name":"Brand A","points":[{"x":299,"y":7.1,"label":"A1"},{"x":499,"y":8.2,"label":"A2"},{"x":799,"y":8.9,"label":"A3"}]},{"name":"Brand B","points":[[349,6.8],[599,7.9],[999,9.1]]}]}
${fence}

${fence}chart
{"type":"radar","title":"Radar","indicators":[{"name":"Speed","max":10},{"name":"Cost","max":10},{"name":"Safety","max":10},{"name":"Comfort","max":10},{"name":"Range","max":10}],"series":[{"name":"Option A","data":[8,6,9,7,5]},{"name":"Option B","data":[6,9,7,6,8]}]}
${fence}

${fence}chart
{"type":"gauge","title":"Gauge","value":64,"min":0,"max":100,"unit":"%","label":"complete"}
${fence}

${fence}chart
{"type":"heatmap","title":"Heatmap","x":["Mon","Tue","Wed","Thu","Fri"],"y":["Morning","Afternoon","Evening"],"matrix":[[3,5,4,6,7],[8,9,7,8,6],[4,3,null,5,9]]}
${fence}

## Other blocks

${fence}stats
{"title":"Key figures","items":[{"label":"Market size","value":"$4.2bn","change":"+18% YoY","trend":"up","sentiment":"positive","note":"[3]"},{"label":"Churn","value":"3.1%","change":"+0.4 pts","trend":"up","sentiment":"negative"},{"label":"Players","value":"120+","trend":"flat"}]}
${fence}

${fence}scorecard
{"title":"Scorecard","criteria":["Price","Battery","Camera","Support"],"max":10,"weights":[2,1,1,1],"options":[{"name":"Phone A","scores":[8,7,9,6],"verdict":"Best all-rounder"},{"name":"Phone B","scores":[9,6,6,8]},{"name":"Phone C","scores":[5,9,8,null],"note":"No support data"}],"source":"Example [4], [5]"}
${fence}

${fence}proscons
{"pros":["Fast to set up","Cheap to run [2]"],"cons":["Limited integrations"],"verdict":"Good for small teams"}
${fence}

${fence}timeline
{"title":"Timeline","items":[{"date":"2019","title":"Founded","description":"Started in a garage [1]."},{"date":"2021","title":"Series A","tag":"Funding"},{"date":"2024","title":"Profitable","highlight":true,"description":"First profitable year."}]}
${fence}

${fence}datatable
{"title":"Data table","columns":[{"key":"name","label":"Company"},{"key":"revenue","label":"Revenue","type":"currency","prefix":"$","unit":"bn","bar":true},{"key":"growth","label":"Growth","type":"percent"},{"key":"founded","label":"Founded","type":"date"}],"rows":[{"name":"Alpha","revenue":12.4,"growth":18,"founded":"2009"},{"name":"Beta","revenue":8.1,"growth":31,"founded":"2014"},{"name":"Gamma","revenue":3.9,"growth":-4,"founded":"1998"}],"sortBy":"revenue","sortDir":"desc","source":"Example [6]"}
${fence}

${fence}mermaid
sequenceDiagram
  participant U as User
  participant A as App
  participant C as Claude
  U->>A: Ask a research question
  A->>C: Plan and brief agents
  C-->>A: Findings with sources
  A-->>U: Interactive document
${fence}

${fence}faq
{"items":[{"q":"Is this real data?","a":"No, the gallery is **illustrative** [7]."},{"q":"Can answers use Markdown?","a":"Yes: *emphasis*, lists and [links](https://example.com) work."}]}
${fence}

${fence}calculator
{"title":"Loan payment","inputs":[{"id":"amount","label":"Loan","value":250000,"min":10000,"max":1000000,"step":5000,"prefix":"$","kind":"slider"},{"id":"rate","label":"Rate","value":5,"min":0,"max":12,"step":0.1,"unit":"%","kind":"slider"},{"id":"years","label":"Term","value":25,"unit":"years"}],"outputs":[{"id":"pay","label":"Monthly payment","formula":"if(rate == 0, amount / (years * 12), amount * (rate / 1200) / (1 - (1 + rate / 1200) ^ (-years * 12)))","prefix":"$","decimals":0,"highlight":true},{"label":"Total interest","formula":"pay * years * 12 - amount","prefix":"$","decimals":0}]}
${fence}

${fence}flashcards
{"cards":[{"front":"Front of card","back":"Back of card"},{"front":"Second card","back":"Another answer"}]}
${fence}

${fence}quiz
{"questions":[{"q":"Which block shows trends over time?","options":["Pie","Line chart","Gauge"],"answer":1,"explanation":"Lines show change over time."}]}
${fence}

## Text features

Inline citations [1], groups [2, 3] and ranges [4-6]. Inline math $E = mc^2$ and display math:

$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$

| Feature | Supported | Notes |
| --- | :---: | --- |
| Tables | Yes | GFM [8] |
| Task lists | Yes | - [x] done |

> [!TIP]
> Tips look like this.

> [!IMPORTANT]
> Important notes look like this.

- [x] Task list item done
- [ ] Task list item open

${fence}ts
const code = 'highlighted code block';
${fence}

${fence}chart
{"type":"line","title":"Broken chart (series length mismatch) — should show an error state","x":["a","b","c"],"series":[{"name":"s","data":[1,2]}]}
${fence}
`;

const SHORT_DOCS: { path: string[]; emojis: string[]; title: string; emoji: string; tags: string[]; summary: string; favorite?: boolean; pinned?: boolean; kind?: Doc['kind'] }[] = [
  { path: ['Work', 'Clients', 'Acme Corp'], emojis: ['💼', '🤝', '🏭'], title: 'Acme Corp: competitor landscape', emoji: '🏭', tags: ['competitors', 'market'], summary: 'Who Acme competes with, how they price, and where the gaps are.', pinned: true },
  { path: ['Work', 'Clients', 'Acme Corp'], emojis: ['💼', '🤝', '🏭'], title: 'Acme Corp: pricing benchmarks', emoji: '🏷️', tags: ['pricing'], summary: 'Price points of comparable products across three regions.' },
  { path: ['Work', 'Market research'], emojis: ['💼', '📈'], title: 'The 2026 market for home batteries', emoji: '🔋', tags: ['energy', 'market'], summary: 'Market size, growth drivers and the leading products.', favorite: true },
  { path: ['Personal', 'Health'], emojis: ['🏡', '🩺'], title: 'Sleep: what the evidence says', emoji: '😴', tags: ['health', 'sleep'], summary: 'How much sleep adults need, and which habits are backed by trials.', favorite: true },
  { path: ['Personal', 'Travel'], emojis: ['🏡', '✈️'], title: 'Two weeks in Japan in spring', emoji: '🗾', tags: ['travel'], summary: 'Route, budget, rail passes and cherry-blossom timing.' },
  { path: ['Learning'], emojis: ['🎓'], title: 'Transformers, explained simply', emoji: '🧠', tags: ['ai', 'learning'], summary: 'Attention, tokens and why scale matters, without the maths.' },
  { path: [], emojis: [], title: 'Untitled meeting notes', emoji: '📝', tags: [], summary: '', kind: 'note' },
  { path: [], emojis: [], title: 'Ideas for the garden', emoji: '🌱', tags: ['garden'], summary: 'Raised beds, native plants and a small pond.', kind: 'imported' },
];

function shortContent(title: string): string {
  return `## Overview

${title} — a short demo document used to fill the library during development [1].

${fence}stats
{"items":[{"label":"Sources","value":"12"},{"label":"Reading time","value":"4 min"}]}
${fence}

## Details

- First point with a citation [1]
- Second point [2]

> [!INSIGHT]
> Demo insight.
`;
}

const REQUEST: ResearchRequest = {
  topic: 'How are solid-state batteries changing electric cars?',
  instructions: 'Focus on timelines and which carmakers are closest to production.',
  templateId: 'deep-dive',
  depth: 'standard',
  agents: 4,
  models: { lead: 'claude-opus-5-6', research: 'claude-opus-5-6', writer: 'claude-opus-5-6', utility: 'claude-opus-5-6' },
  effort: 'high',
  webSearch: true,
  webFetch: true,
  searchesPerAgent: 6,
  factCheck: false,
  destination: { mode: 'auto' },
};

const PLAN: ResearchPlan = {
  title: 'Solid-state batteries and the future of EVs',
  subtitle: 'Who is closest to production, and what it means for range, cost and safety',
  emoji: '🔋',
  objective: 'Explain the technology, map the players and timelines, and assess what changes for drivers.',
  agents: [
    { id: 'a1', name: 'Technology Analyst', role: 'Explains the chemistry and engineering hurdles', focus: 'How solid-state cells differ from lithium-ion', instructions: '…', queries: ['solid-state battery how it works', 'solid electrolyte dendrites'] },
    { id: 'a2', name: 'Industry Scout', role: 'Maps carmakers and cell suppliers', focus: 'Who is closest to mass production', instructions: '…', queries: ['Toyota solid-state battery 2027', 'QuantumScape production'] },
    { id: 'a3', name: 'Cost Modeller', role: 'Finds cost and price data', focus: 'Cost per kWh trajectories', instructions: '…', queries: ['solid-state battery cost per kWh forecast'] },
    { id: 'a4', name: 'Safety Reviewer', role: 'Looks at safety and reliability evidence', focus: 'Thermal runaway and lifetime', instructions: '…', queries: ['solid-state battery safety thermal runaway'] },
  ],
  outline: [
    { heading: 'What makes a battery solid-state', purpose: 'Explain the technology', visuals: ['mermaid: cell diagram'] },
    { heading: 'Who is closest to production', purpose: 'Players and timelines', visuals: ['timeline', 'datatable'] },
    { heading: 'Cost and range', purpose: 'Economics', visuals: ['chart: line of cost per kWh'] },
  ],
  dataWishlist: ['cost per kWh by year', 'energy density Wh/kg', 'announced production dates'],
};

/**
 * Agent states for a demo job. Times are relative to `end` (the moment the job
 * was last active) so finished jobs never show agents that started after the
 * job ended. `failed` = every agent stopped on `error`.
 */
function agentStates(status: 'running' | 'done' | 'mixed' | 'failed', end = Date.now(), error?: string): AgentState[] {
  return PLAN.agents.map((a, i) => {
    const st: AgentState['status'] =
      status === 'done' ? 'done' : status === 'failed' ? 'error' : status === 'running' ? (i < 2 ? 'running' : 'waiting') : (['done', 'running', 'error', 'waiting'] as const)[i];
    const startedAt = st === 'waiting' ? undefined : end - 90_000 + i * 5_000;
    const failed = status === 'failed';
    return {
      id: a.id,
      status: st,
      startedAt,
      finishedAt: st === 'done' ? end - 10_000 : failed && startedAt ? startedAt + 2_000 : undefined,
      searches: st === 'waiting' || failed ? [] : a.queries.map((q, k) => ({ query: q, at: end - 80_000 + k * 9_000, results: 8 + k })),
      sourceUrls: st === 'waiting' || failed ? [] : [`https://example.com/source-${i + 1}`],
      findings: st === 'done' ? `### Findings\n\nDemo findings from ${a.name} [${i + 1}].` : undefined,
      error: st === 'error' ? (error ?? 'The agent hit the rate limit and will retry.') : undefined,
      usage: st === 'waiting' ? undefined : failed ? { ...emptyUsage(), requests: 1 } : { ...emptyUsage(), inputTokens: 42_000, outputTokens: 5_200, webSearches: 4, requests: 2, costUsd: 0.31 },
      fetches: st === 'waiting' || failed ? 0 : 2,
    };
  });
}

export async function seed(): Promise<void> {
  const now = Date.now();
  useSettings.getState().set({ onboarded: true });

  // Documents
  const sampleFolder = await ensureFolderPath(['Samples'], { createdBy: 'user', emojis: ['🧪'] });
  const sample = await createDoc({ ...SAMPLE_DOC, folderId: sampleFolder, favorite: true, createdAt: now - 2 * DAY, updatedAt: now - 2 * DAY, lastOpenedAt: now - 3_600_000 });
  const galleryFolder = await ensureFolderPath(['Dev', 'Block gallery'], { createdBy: 'user', emojis: ['🛠️', '🧩'] });
  await createDoc({
    folderId: galleryFolder,
    title: 'Block gallery',
    subtitle: 'Every Research Markdown block, for visual testing',
    emoji: '🧩',
    summary: 'All block types with illustrative data, plus one deliberately broken block.',
    takeaways: ['Charts of every type', 'All interactive blocks', 'Error state for invalid blocks'],
    tags: ['dev', 'gallery'],
    content: GALLERY,
    sources: GALLERY_SOURCES,
    pinned: true,
    createdAt: now - DAY,
    updatedAt: now - DAY,
    lastOpenedAt: now - 600_000,
  });
  for (const [i, d] of SHORT_DOCS.entries()) {
    const folderId = d.path.length ? await ensureFolderPath(d.path, { createdBy: 'user', emojis: d.emojis }) : ROOT_ID;
    await createDoc({
      folderId,
      title: d.title,
      emoji: d.emoji,
      tags: d.tags,
      summary: d.summary || undefined,
      content: shortContent(d.title),
      sources: GALLERY_SOURCES.slice(0, 2),
      favorite: d.favorite,
      pinned: d.pinned,
      kind: d.kind ?? 'research',
      createdAt: now - (i + 3) * DAY,
      updatedAt: now - (i + 3) * DAY,
      lastOpenedAt: i % 2 ? now - (i + 1) * 7_200_000 : undefined,
    });
  }
  await ensureFolderPath(['Work', 'Archive'], { createdBy: 'user', emojis: ['💼', '🗄️'] });

  // Jobs. Every timestamp is relative to the job's own `createdAt`, so the
  // timeline reads in order (created → started → agents → finished).
  const baseJob = (id: string, patch: Partial<Job>, createdAt = now - 130_000): Job => ({
    id,
    kind: 'research',
    status: 'done',
    request: REQUEST,
    title: PLAN.title,
    emoji: PLAN.emoji,
    plan: PLAN,
    agents: agentStates('done', createdAt + 130_000),
    sources: GALLERY_SOURCES,
    log: [
      { at: createdAt + 10_000, level: 'info', message: 'Planning the research' },
      { at: createdAt + 30_000, level: 'success', message: 'Plan ready: 4 agents' },
    ],
    usage: { ...emptyUsage(), inputTokens: 260_000, outputTokens: 31_000, webSearches: 19, requests: 11, costUsd: 1.92 },
    createdAt,
    updatedAt: now,
    startedAt: createdAt + 5_000,
    ...patch,
  });
  const doneAt = now - 2 * DAY;
  const interruptedAt = now - 5 * DAY;
  const failedAt = now - 6 * DAY;
  const failedEnd = failedAt + 52_000;
  const accessError = 'Your API key does not have access to this model.';
  await db.jobs.bulkPut([
    baseJob('job_running', { status: 'researching', phase: 'research', agents: agentStates('running'), finishedAt: undefined, usage: { ...emptyUsage(), inputTokens: 84_000, outputTokens: 10_400, webSearches: 8, requests: 4, costUsd: 0.62 } }),
    baseJob('job_writing', { status: 'writing', phase: 'write', title: 'Heat pumps vs gas boilers in cold climates', emoji: '🔥', draft: '## Why this matters\n\nHeat pumps move heat rather than generating it [1]…' }),
    baseJob('job_done', { status: 'done', docId: sample.id, agents: agentStates('done', doneAt - 60_000), finishedAt: doneAt, updatedAt: doneAt, seen: false, title: SAMPLE_DOC.title, emoji: SAMPLE_DOC.emoji }, doneAt - 300_000),
    baseJob('job_interrupted', { status: 'interrupted', phase: 'research', agents: agentStates('mixed', interruptedAt + 150_000), updatedAt: interruptedAt + 150_000, title: 'The best e-readers for 2026', emoji: '📚' }, interruptedAt),
    baseJob(
      'job_error',
      {
        status: 'error',
        phase: 'research',
        error: accessError,
        title: 'Lithium supply chain risks',
        emoji: '⛏️',
        agents: agentStates('failed', failedAt + 122_000, accessError),
        log: [
          { at: failedAt + 10_000, level: 'info', message: 'Planning the research' },
          { at: failedAt + 30_000, level: 'success', message: 'Plan ready: 4 agents' },
          { at: failedEnd, level: 'error', message: accessError },
        ],
        usage: { ...emptyUsage(), inputTokens: 6_200, outputTokens: 900, requests: 5, costUsd: 0.05 },
        finishedAt: failedEnd,
        updatedAt: failedEnd,
      },
      failedAt,
    ),
  ]);

  // Usage: 60 days, deterministic pseudo-random
  let x = 42;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const models = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'];
  const kinds: UsageRecord['kind'][] = ['plan', 'research', 'write', 'finalize', 'chat', 'organize'];
  const records: Omit<UsageRecord, 'id'>[] = [];
  for (let d = 60; d >= 0; d--) {
    const n = Math.floor(rand() * 9);
    for (let k = 0; k < n; k++) {
      const model = models[Math.floor(rand() * (rand() < 0.8 ? 2 : 4))];
      const kind = kinds[Math.floor(rand() * kinds.length)];
      const u = usageFromApi(model, {
        input_tokens: Math.floor(5_000 + rand() * 60_000),
        output_tokens: Math.floor(500 + rand() * 9_000),
        cache_read_input_tokens: Math.floor(rand() * 20_000),
        server_tool_use: { web_search_requests: kind === 'research' ? Math.floor(rand() * 8) : 0 },
      });
      records.push({
        at: now - d * DAY - Math.floor(rand() * DAY * 0.9),
        model,
        kind,
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        cacheReadTokens: u.cacheReadTokens,
        cacheWriteTokens: u.cacheWriteTokens,
        webSearches: u.webSearches,
        webFetches: u.webFetches,
        costUsd: u.costUsd,
      });
    }
  }
  await db.usage.bulkAdd(records as UsageRecord[]);
  live('job_running');
}

/** Fill the runtime store with plausible streaming state for a running job. */
export function live(jobId: string): void {
  const rt = runtime();
  rt.ensure(jobId);
  rt.setDetail(jobId, 'Agents are searching the web');
  rt.patchAgent(jobId, 'a1', { activity: 'Reading: “Solid electrolytes explained”' });
  rt.appendAgent(jobId, 'a1', 'thinking', 'The key difference is the electrolyte: a solid instead of a flammable liquid. I should find energy-density figures… ');
  rt.appendAgent(jobId, 'a1', 'text', 'Solid-state cells replace the liquid electrolyte with a ceramic or polymer [1]. ');
  rt.patchAgent(jobId, 'a2', { activity: 'Searching: “Toyota solid-state battery 2027”' });
  rt.appendAgent(jobId, 'a2', 'thinking', 'Several carmakers have announced pilot lines; I need dates and volumes. ');
}

export async function reset(): Promise<void> {
  await db.delete();
  localStorage.removeItem('urnd-settings');
  location.reload();
}

export function exposeDevHelpers(): void {
  (window as unknown as { __urnd: unknown }).__urnd = { seed, reset, live, db };
}
