/**
 * A ready-made "research scenario": one mock handler that answers every kind of call the
 * app makes (planner, web researchers, writer, reviewer, finaliser, chat, organiser, key
 * checks) with plausible, valid content. Roles are recognised from the request: structured
 * output (output_config.format) gets JSON generated from its schema; web tools mean a
 * researcher (or chat with web search); otherwise keywords in the system prompt decide.
 * Override any role with `respond`, or the JSON with `structured`.
 */
import { hasTool, lastUserText, outputSchema, systemText, type MockHandler, type MockRequest } from './request.ts';
import {
  apiErrors,
  errorResponse,
  messageResponse,
  modelsResponse,
  structuredScript,
  type MessageScript,
  type MockModel,
  type MockResponse,
  type MockSearchResult,
  type ScriptBlock,
} from './wire.ts';

export type MockRole = 'structured' | 'researcher' | 'writer' | 'reviewer' | 'chat' | 'planner' | 'other';

export interface ScenarioOptions {
  /** Replace the answer for a role. */
  respond?: Partial<Record<MockRole, (req: MockRequest) => MockResponse | Promise<MockResponse>>>;
  /** JSON for structured-output calls (default: generated from the request's schema). */
  structured?: (req: MockRequest, schema: Record<string, unknown>) => unknown;
  /** Which keys are accepted (default: starts with "sk-ant-" and doesn't contain "invalid"). */
  isValidKey?: (key: string | undefined) => boolean;
  /** Pause between streamed events, ms (vitest mock fetch only). */
  delayMs?: number;
  /** What GET /v1/models lists. */
  models?: MockModel[];
}

const defaultValidKey = (key: string | undefined) => !!key && key.startsWith('sk-ant-') && !key.includes('invalid');

const ROLE_PATTERNS: [MockRole, RegExp][] = [
  ['chat', /\bchat\b|conversation|research assistant inside|answer (the )?(user'?s? )?questions?|questions? about (this|the|a) (research )?document/i],
  ['reviewer', /fact[- ]?check|\breview(er|ing)?\b/i],
  ['writer', /research markdown|\bwrit(e|er|ing)\b/i],
  ['planner', /\bplan(ner|ning)?\b|lead researcher/i],
];

const roleIn = (text: string): MockRole | undefined => ROLE_PATTERNS.find(([, re]) => re.test(text))?.[0];

export function detectRole(req: MockRequest): MockRole {
  if (req.body?.output_config?.format) return 'structured';
  const system = systemText(req);
  // The opening sentence names the persona ("You are the lead writer…"); the rest of a
  // prompt often mentions the other roles too.
  const opening = system.split(/\n|(?<=\.)\s/)[0] ?? '';
  const role = roleIn(opening) ?? roleIn(system);
  if (hasTool(req, 'web_search') || hasTool(req, 'web_fetch')) return role === 'chat' ? 'chat' : 'researcher';
  return role ?? 'other';
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'topic';

/**
 * The research topic: a <topic>…</topic> (or <question>/<request>) tag, else a "Topic: …"
 * line, else the first line of the last user message.
 */
export function topicOf(req: MockRequest): string {
  const text = lastUserText(req);
  const tagged = text.match(/<(topic|question|request)\b[^>]*>\s*([\s\S]*?)\s*<\/\1>/i)?.[2]?.split('\n')[0];
  const labelled = text.match(/(?:^|\n)\s*(?:topic|question|subject|research)\s*[:-]\s*(.+)/i)?.[1];
  const line = (tagged ?? labelled ?? text.split('\n').find((l) => l.trim()) ?? '').trim();
  return line.replace(/[.?!]+$/, '').slice(0, 80) || 'solid-state batteries';
}

/** Four plausible sources for a topic. */
export function sourcesFor(topic: string): MockSearchResult[] {
  const s = slug(topic);
  return [
    { url: `https://www.example-research.org/${s}/overview`, title: `${cap(topic)}: an overview`, pageAge: 'March 3, 2026' },
    { url: `https://data.example-stats.com/${s}/market-2026`, title: `${cap(topic)} market data 2026`, pageAge: 'June 18, 2026' },
    { url: `https://news.example-times.com/2026/${s}-outlook`, title: `What's next for ${topic}`, pageAge: 'October 2, 2026' },
    { url: `https://journal.example-science.edu/${s}/review`, title: `A systematic review of ${topic}`, pageAge: 'January 12, 2026' },
  ];
}

/** A valid Research Markdown document (no H1) with stats, a chart, a timeline and [n] citations. */
export function writerDocument(topic: string): string {
  const t = cap(topic);
  const fence = '```';
  return [
    `${t} has moved from pilot projects to early mass adoption in three years, driven by falling costs and clearer rules [1, 2].`,
    '',
    '> [!INSIGHT]',
    `> Costs for ${topic} fell by about 40% since 2023, while adoption roughly doubled [1].`,
    '',
    '## The numbers at a glance',
    '',
    `${fence}stats`,
    JSON.stringify({
      items: [
        { label: 'Market size (2026)', value: '$42bn', change: '+18% YoY', trend: 'up', sentiment: 'positive', note: 'Estimate [2]' },
        { label: 'Adoption', value: '36%', change: '+9 pts', trend: 'up', sentiment: 'positive', note: '[2]' },
        { label: 'Average cost', value: '$118', change: '-40% since 2023', trend: 'down', sentiment: 'positive', note: '[1]' },
      ],
    }),
    fence,
    '',
    '## How adoption grew',
    '',
    `Adoption rose every year since 2022, with the steepest gains after prices dropped [2].`,
    '',
    `${fence}chart`,
    JSON.stringify({
      type: 'line',
      title: `${t} adoption`,
      unit: '%',
      x: ['2022', '2023', '2024', '2025', '2026'],
      series: [{ name: 'Adoption', data: [8, 12, 19, 27, 36] }],
      source: 'Industry survey [2]',
      note: '2026 is an estimate.',
    }),
    fence,
    '',
    '## Key milestones',
    '',
    `${fence}timeline`,
    JSON.stringify({
      title: 'Key milestones',
      items: [
        { date: '2022', title: 'First pilots', description: 'Early trials in three countries [4].' },
        { date: '2024', title: 'Commercial launch', description: 'Prices fall below the key threshold [1].' },
        { date: '2026', title: 'Early mass adoption', highlight: true },
      ],
    }),
    fence,
    '',
    '## What to watch',
    '',
    `- **Supply**: raw-material bottlenecks could slow growth [3].`,
    `- **Regulation**: new standards are due in 2027 [3, 4].`,
    `- **Competition**: incumbents are cutting prices to defend share [2].`,
    '',
  ].join('\n');
}

function researcherScript(req: MockRequest): MessageScript {
  const topic = topicOf(req);
  const src = sourcesFor(topic);
  const blocks: ScriptBlock[] = [
    { thinking: `I'll look for recent data on ${topic}, then check the main sources.` },
    { search: { query: `${topic} latest data 2026`, results: src.slice(0, 3) } },
    { search: { query: `${topic} outlook risks`, results: src.slice(1) } },
  ];
  if (hasTool(req, 'web_fetch')) blocks.push({ fetch: { url: src[0].url, title: src[0].title, text: `${cap(topic)} costs have fallen by roughly 40% since 2023.` } });
  blocks.push(
    { text: `Here is what the sources say about ${topic}.\n\n` },
    { text: 'Adoption roughly doubled between 2023 and 2026, reaching about 36% of the market.', citations: [{ url: src[1].url, title: src[1].title, citedText: 'adoption reached 36% in 2026' }] },
    { text: ' ' },
    { text: 'Costs fell by about 40% over the same period.', citations: [{ url: src[0].url, title: src[0].title, citedText: 'costs have fallen by roughly 40% since 2023' }] },
    { text: '\n\nThe main open questions are supply constraints and new regulation due in 2027.', citations: [{ url: src[2].url, title: src[2].title, citedText: 'new standards are expected in 2027' }] },
  );
  return { model: req.body?.model, blocks };
}

function textScript(req: MockRequest, text: string, thinking?: string): MessageScript {
  return { model: req.body?.model, blocks: [...(thinking ? [{ thinking }] : []), { text }] };
}

/* ───────────────────────────── JSON from a schema ───────────────────────────── */

type Schema = Record<string, unknown>;
const isSchema = (v: unknown): v is Schema => typeof v === 'object' && v !== null && !Array.isArray(v);

function resolve(s: Schema, root: Schema): Schema {
  const ref = s.$ref;
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return s;
  let cur: unknown = root;
  for (const part of ref.slice(2).split('/')) cur = isSchema(cur) ? cur[part] : undefined;
  return isSchema(cur) ? cur : {};
}

/** Limits the schema sanitiser wrote into descriptions ("Must be at most 80 characters long."). */
function limit(s: Schema, pattern: RegExp): number | undefined {
  const m = typeof s.description === 'string' ? s.description.match(pattern) : null;
  return m ? Number(m[1]) : undefined;
}

function fakeString(name: string, s: Schema, topic: string, i: number): string {
  const n = name.toLowerCase();
  let out: string;
  if (s.format === 'uri' || /url|link|href/.test(n)) out = `https://www.example-research.org/${slug(topic)}/${i + 1}`;
  else if (s.format === 'date-time') out = '2026-11-30T09:00:00Z';
  else if (s.format === 'date') out = '2026-11-30';
  else if (/(Id|_id|^id)$/.test(name)) out = `${n.replace(/_?id$/, '') || 'item'}_${i + 1}`;
  else if (/emoji|icon/.test(n)) out = '🔋';
  else if (/path/.test(n)) out = ['Research', cap(topic).split(/[:,?]/)[0].slice(0, 40), 'Deep dives'][i % 3];
  else if (/title|name|heading|label|folder/.test(n)) out = i ? `${cap(topic)}: angle ${i + 1}` : cap(topic);
  else if (/content|markdown|body|document/.test(n)) out = writerDocument(topic);
  else if (/query|search/.test(n)) out = `${topic} ${['latest data', 'market size', 'outlook', 'risks'][i % 4]}`;
  else if (/tag|keyword/.test(n)) out = ['research', 'analysis', 'market', 'technology'][i % 4];
  else if (/colou?r/.test(n)) out = 'blue';
  else if (/date|year|when/.test(n)) out = '2026-11-30';
  else out = `A focused look at ${topic}: the evidence, the numbers and the open questions${i ? ` (${i + 1})` : ''}.`;
  const min = limit(s, /at least (\d+) characters/);
  const max = limit(s, /at most (\d+) characters/);
  if (min && out.length < min) out = out.padEnd(min, ' More detail follows.');
  return max ? out.slice(0, max) : out;
}

/** A JSON value that satisfies `schema` (as sent in output_config.format), with topical strings. */
export function fakeFromSchema(schema: Schema, topic: string, root: Schema = schema, name = '', i = 0, depth = 0): unknown {
  if (depth > 10) return null;
  const s = resolve(schema, root);
  if ('const' in s) return s.const;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  if (Array.isArray(s.anyOf) && s.anyOf.length) {
    const branch = s.anyOf.find((b) => isSchema(b) && b.type !== 'null') ?? s.anyOf[0];
    return fakeFromSchema(branch as Schema, topic, root, name, i, depth + 1);
  }
  if (Array.isArray(s.allOf)) return Object.assign({}, ...s.allOf.map((b) => fakeFromSchema(b as Schema, topic, root, name, i, depth + 1)));
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== 'null') : s.type;
  switch (type) {
    case 'object': {
      const props = isSchema(s.properties) ? s.properties : {};
      return Object.fromEntries(Object.entries(props).map(([k, v]) => [k, fakeFromSchema(v as Schema, topic, root, k, 0, depth + 1)]));
    }
    case 'array': {
      const min = limit(s, /at least (\d+) items/) ?? (typeof s.minItems === 'number' ? s.minItems : 1);
      const max = limit(s, /at most (\d+) items/) ?? 3;
      const count = Math.max(min, Math.min(3, max));
      const item = name.replace(/ies$/, 'y').replace(/s$/, '');
      return Array.from({ length: count }, (_, k) => fakeFromSchema(isSchema(s.items) ? s.items : {}, topic, root, item, k, depth + 1));
    }
    case 'integer':
    case 'number': {
      const num = /(-?\d+(?:\.\d+)?)/.source;
      const lo = limit(s, new RegExp(`at least ${num}`)) ?? limit(s, new RegExp(`more than ${num}`));
      const hi = limit(s, new RegExp(`at most ${num}`)) ?? limit(s, new RegExp(`less than ${num}`));
      const value = Math.min(hi ?? 3, Math.max(lo ?? 0, 3));
      return type === 'integer' ? Math.ceil(value) : value;
    }
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return fakeString(name, s, topic, i);
  }
}

/* ───────────────────────────── The handler ───────────────────────────── */

function scriptFor(role: MockRole, req: MockRequest, opts: ScenarioOptions): MessageScript {
  const topic = topicOf(req);
  switch (role) {
    case 'structured': {
      const schema = outputSchema(req) ?? {};
      const data = opts.structured ? opts.structured(req, schema) : fakeFromSchema(schema, topic);
      return structuredScript(data, { model: req.body?.model, thinking: 'Working out the structure.' });
    }
    case 'researcher':
      return researcherScript(req);
    case 'writer':
    case 'reviewer':
      return textScript(req, writerDocument(topic), `Drafting the document on ${topic} from the findings.`);
    case 'chat':
      return textScript(req, `Short answer: costs for ${topic} fell about 40% since 2023 while adoption roughly doubled [1]. The document's "What to watch" section covers the main risks [3].`);
    case 'planner':
      return textScript(req, `1. Market size and growth of ${topic}\n2. Costs and technology\n3. Risks and regulation\n4. Outlook to 2030`, 'Splitting the topic into angles.');
    default:
      return textScript(req, `Done: ${topic}.`);
  }
}

export function researchScenario(opts: ScenarioOptions = {}): MockHandler {
  const validKey = opts.isValidKey ?? defaultValidKey;
  return async (req) => {
    if (req.method === 'OPTIONS') return { status: 204, headers: {}, body: '' };
    if (!validKey(req.apiKey)) return apiErrors.auth();
    if (req.path === '/v1/models') return modelsResponse(req, opts.models);
    if (req.path !== '/v1/messages') return errorResponse(404, 'not_found_error', `Not found: ${req.path}`);
    const role = detectRole(req);
    const custom = opts.respond?.[role];
    if (custom) return custom(req);
    return messageResponse(req, scriptFor(role, req, opts), { delayMs: opts.delayMs });
  };
}
