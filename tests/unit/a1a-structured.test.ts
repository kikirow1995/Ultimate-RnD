import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { callStructured } from '@/ai/call';
import { describeError, OutputFormatError, RefusalError, setTestFetch } from '@/ai/client';
import { extractJson, normalizeEnumCase, parseStructured, toOutputSchema } from '@/ai/schema';
import { db } from '@/db/db';
import { setApiKey } from '@/stores/apiKey';
import { getSettings } from '@/stores/settings';
import {
  createMockFetch,
  fakeFromSchema,
  messageResponse,
  outputSchema,
  structuredScript,
  type MessageScript,
  type MockHandler,
} from '../mocks/anthropic';

const KEY = 'sk-ant-test-0123456789abcdefghijklmnop';

type Json = Record<string, unknown>;

function useMock(handler: MockHandler) {
  const mock = createMockFetch(handler);
  setTestFetch(mock.fetch);
  return mock;
}

function scripts(...list: MessageScript[]): MockHandler {
  let n = 0;
  return (req) => messageResponse(req, list[Math.min(n++, list.length - 1)]);
}

/** Every object node in a JSON schema (to check API rules hold everywhere). */
function objectNodes(node: unknown, out: Json[] = []): Json[] {
  if (Array.isArray(node)) node.forEach((n) => objectNodes(n, out));
  else if (node && typeof node === 'object') {
    const n = node as Json;
    if (n.type === 'object' || (Array.isArray(n.type) && n.type.includes('object'))) out.push(n);
    Object.values(n).forEach((v) => objectNodes(v, out));
  }
  return out;
}

const Plan = z.object({
  title: z.string().min(3).max(80),
  priority: z.enum(['low', 'medium', 'high']),
  steps: z
    .array(z.object({ name: z.string(), minutes: z.number().int().min(1).max(600), note: z.string().optional() }))
    .min(2)
    .max(6),
});

const validPlan = {
  title: 'Tidal power study',
  priority: 'high',
  steps: [
    { name: 'Search', minutes: 10 },
    { name: 'Write', minutes: 30, note: 'Keep it short' },
  ],
};

beforeEach(async () => {
  setApiKey(KEY);
  getSettings().set({ serverFallbacks: true, showThinking: true, maxParallel: 4, monthlyBudgetUsd: 0, liveModels: [] });
  await db.usage.clear();
});

afterEach(() => {
  setTestFetch(null);
});

describe('toOutputSchema', () => {
  it('produces the API subset: closed objects, no numeric or length bounds, minItems at most 1', () => {
    const schema = toOutputSchema(Plan, 'plan');
    expect(schema.title).toBe('plan');
    expect(schema).not.toHaveProperty('$schema');
    const nodes = objectNodes(schema);
    expect(nodes.length).toBe(2);
    for (const n of nodes) expect(n.additionalProperties).toBe(false);
    const text = JSON.stringify(schema);
    for (const banned of ['minLength', 'maxLength', 'minimum', 'maximum', 'maxItems', 'oneOf', 'pattern', '"not"'])
      expect(text).not.toContain(banned);
    const props = schema.properties as Record<string, Json>;
    expect(props.title.description).toBe('Must be at least 3 characters long, at most 80 characters long.');
    expect(props.priority.enum).toEqual(['low', 'medium', 'high']);
    expect(props.steps.minItems).toBe(1);
    expect(props.steps.description).toBe('Must have at least 2 items, at most 6 items.');
    const step = props.steps.items as Json;
    expect(step.required).toEqual(['name', 'minutes']);
    const minutes = (step.properties as Record<string, Json>).minutes;
    expect(minutes).toEqual({ type: 'integer', description: 'Must be at least 1, at most 600.' });
  });

  it('keeps supported formats, drops their patterns and states other patterns', () => {
    const schema = toOutputSchema(
      z.object({ when: z.iso.datetime(), url: z.url(), email: z.email(), code: z.string().regex(/^[A-Z]{3}$/).describe('Currency code') }),
    );
    const props = schema.properties as Record<string, Json>;
    expect(props.when).toEqual({ type: 'string', format: 'date-time' });
    expect(props.url).toEqual({ type: 'string', format: 'uri' });
    expect(props.email).toEqual({ type: 'string', format: 'email' });
    expect(props.code).toEqual({ type: 'string', description: 'Currency code (Must match the regular expression ^[A-Z]{3}$)' });
  });

  it('turns oneOf into anyOf, enum-keyed records into properties and tuples into items', () => {
    const schema = toOutputSchema(
      z.object({
        block: z.discriminatedUnion('kind', [z.object({ kind: z.literal('chart'), series: z.array(z.number()) }), z.object({ kind: z.literal('note'), text: z.string() })]),
        scores: z.record(z.enum(['cost', 'speed']), z.number()),
        pair: z.tuple([z.string(), z.number()]),
        maybe: z.string().nullable(),
        later: z.string().optional(),
      }),
    );
    const props = schema.properties as Record<string, Json>;
    expect(props.block).not.toHaveProperty('oneOf');
    expect((props.block.anyOf as Json[]).map((b) => (b.properties as Record<string, Json>).kind.const)).toEqual(['chart', 'note']);
    expect(props.scores).toEqual({
      type: 'object',
      required: ['cost', 'speed'],
      properties: { cost: { type: 'number' }, speed: { type: 'number' } },
      additionalProperties: false,
    });
    expect(props.pair.items).toEqual({ anyOf: [{ type: 'string' }, { type: 'number' }] });
    expect(props.maybe).toEqual({ type: ['string', 'null'] });
    expect(schema.required).toEqual(['block', 'scores', 'pair', 'maybe']);
    for (const n of objectNodes(schema)) expect(n.additionalProperties).toBe(false);
  });

  it('returns byte-identical schemas for the same zod schema and rejects recursive ones', () => {
    expect(JSON.stringify(toOutputSchema(Plan, 'plan'))).toBe(JSON.stringify(toOutputSchema(Plan, 'plan')));
    expect(toOutputSchema(Plan)).toBe(toOutputSchema(Plan));
    interface Node {
      name: string;
      children: Node[];
    }
    const Tree: z.ZodType<Node> = z.object({ name: z.string(), get children() {
      return z.array(Tree);
    } });
    expect(() => toOutputSchema(Tree)).toThrow();
  });
});

describe('parsing structured replies', () => {
  it('extracts JSON from plain, fenced or chatty replies', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":[1,2]}\n```')).toEqual({ a: [1, 2] });
    expect(extractJson('Here you go: {"a":true} Hope that helps.')).toEqual({ a: true });
    expect(extractJson('[1,2]')).toEqual([1, 2]);
    expect(() => extractJson('no json here')).toThrow();
  });

  it('matches enum values case-insensitively, through arrays, unions and refs', () => {
    const Schema = z.object({
      level: z.enum(['low', 'high']),
      tags: z.array(z.enum(['Market', 'Tech'])),
      item: z.discriminatedUnion('kind', [z.object({ kind: z.literal('chart') }), z.object({ kind: z.literal('note'), tone: z.enum(['calm']) })]),
    });
    const json = toOutputSchema(Schema);
    const fixed = normalizeEnumCase({ level: 'HIGH', tags: ['market', 'TECH', 'other'], item: { kind: 'Note', tone: 'CALM' } }, json);
    expect(fixed).toEqual({ level: 'high', tags: ['Market', 'Tech', 'other'], item: { kind: 'note', tone: 'calm' } });
    const parsed = parseStructured('{"level":"Low","tags":[],"item":{"kind":"CHART"}}', Schema, json);
    expect(parsed).toEqual({ ok: true, data: { level: 'low', tags: [], item: { kind: 'chart' } } });
  });

  it('reports readable issues', () => {
    const json = toOutputSchema(Plan);
    const bad = parseStructured('{"title":"Hi","priority":"urgent","steps":[]}', Plan, json);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.issues.some((i) => i.startsWith('title:'))).toBe(true);
    expect(bad.issues.some((i) => i.startsWith('priority:'))).toBe(true);
    expect(bad.issues.some((i) => i.startsWith('steps:'))).toBe(true);
    const notJson = parseStructured('{"title": ', Plan, json);
    expect(notJson.ok ? [] : notJson.issues[0]).toMatch(/^the reply is not valid JSON/);
  });

  it('fakeFromSchema (mock) produces data that passes the zod schema', () => {
    const json = toOutputSchema(Plan, 'plan');
    expect(Plan.safeParse(fakeFromSchema(json, 'tidal power')).success).toBe(true);
  });
});

describe('callStructured', () => {
  it('sends the schema in output_config.format and returns validated data', async () => {
    const mock = useMock(scripts(structuredScript({ ...validPlan, priority: 'HIGH' }, { thinking: 'Structuring.' })));
    const { data, result } = await callStructured({
      kind: 'organize',
      model: 'claude-opus-5-5',
      system: 'Plan the work.',
      messages: [{ role: 'user', content: 'Plan a study of tidal power.' }],
      schema: Plan,
      schemaName: 'plan',
    });
    expect(data).toEqual(validPlan);
    expect(result.usage.requests).toBe(1);
    const req = mock.messageRequests()[0];
    expect(req.body!.output_config).toEqual({ effort: 'high', format: { type: 'json_schema', schema: toOutputSchema(Plan, 'plan') } });
    expect(outputSchema(req)).toEqual(toOutputSchema(Plan, 'plan'));
    expect(req.body).not.toHaveProperty('tools');
    expect(req.body).not.toHaveProperty('cache_control');
  });

  it('asks again from scratch when the schema could not be enforced', async () => {
    const broken: MessageScript = { blocks: [{ text: '{"title": "Tid' }], stopReason: 'schema_enforcement_failed' };
    const mock = useMock(scripts(broken, structuredScript(validPlan)));
    const ask = () => callStructured({ kind: 'organize', model: 'claude-opus-5-6', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan });
    expect((await ask()).data).toEqual(validPlan);
    const [first, second] = mock.messageRequests();
    expect(second.body!.messages).toEqual(first.body!.messages);

    useMock(scripts(broken));
    expect(describeError(await ask().catch((e: unknown) => e))).toMatchObject({ retryable: true });
  });

  it('reads the JSON even when Claude wrote a sentence before it', async () => {
    useMock(scripts({ blocks: [{ text: 'Here is the plan {as asked}.' }, { thinking: 'Now the JSON.' }, { text: JSON.stringify(validPlan) }] }));
    const { data } = await callStructured({ kind: 'organize', model: 'claude-opus-5-6', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan });
    expect(data).toEqual(validPlan);
  });

  it('repairs an invalid reply with one extra turn that lists the problems', async () => {
    const mock = useMock(scripts(structuredScript({ title: 'Hi', priority: 'high', steps: [] }), structuredScript(validPlan)));
    const restarts: number[] = [];
    const { data, result } = await callStructured({
      kind: 'organize',
      model: 'claude-opus-5-5',
      system: 'Plan the work.',
      messages: [{ role: 'user', content: 'Plan a study.' }],
      schema: Plan,
      onRestart: () => restarts.push(1),
    });
    expect(data).toEqual(validPlan);
    expect(restarts).toEqual([1]);
    expect(result.usage.requests).toBe(2);
    const second = mock.messageRequests()[1].body!.messages!;
    expect(second.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(second[1].content).toEqual([{ type: 'text', text: JSON.stringify({ title: 'Hi', priority: 'high', steps: [] }) }]);
    const repair = second[2].content as string;
    expect(repair).toContain('did not match the required JSON schema');
    expect(repair).toMatch(/- title: /);
    expect(repair).toMatch(/- steps: /);
  });

  it('asks for a shorter reply when the first one was cut off', async () => {
    const mock = useMock(scripts({ blocks: [{ text: '{"title":"Tidal power study","prio' }], stopReason: 'max_tokens' }, structuredScript(validPlan)));
    const { data } = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan });
    expect(data).toEqual(validPlan);
    const repair = mock.messageRequests()[1].body!.messages![2].content as string;
    expect(repair).toContain('cut off');
  });

  it('throws OutputFormatError when the repair also fails', async () => {
    useMock(scripts(structuredScript({ title: 'Hi' })));
    const err = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(OutputFormatError);
    expect((err as OutputFormatError).truncated).toBe(false);
    expect((err as OutputFormatError).issues.length).toBeGreaterThan(0);
    expect(describeError(err)).toMatchObject({ title: "Claude’s answer wasn’t usable", retryable: true });
    expect(await db.usage.count()).toBe(2);
  });

  it('reports a reply that was cut off twice as truncated', async () => {
    useMock(scripts({ blocks: [{ text: '{"title":' }], stopReason: 'max_tokens' }));
    const err = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(OutputFormatError);
    expect((err as OutputFormatError).truncated).toBe(true);
    expect(describeError(err).title).toBe("Claude’s answer was cut off");
  });

  it('throws RefusalError when Claude declines', async () => {
    const mock = useMock(scripts({ blocks: [], stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'cyber', explanation: null } }));
    const err = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(RefusalError);
    expect((err as RefusalError).category).toBe('cyber');
    expect(describeError(err)).toMatchObject({ kind: 'refusal', retryable: false });
    expect(describeError(err).message).toContain('cybersecurity');
    expect(mock.messageRequests()).toHaveLength(1);
  });

  it('puts the schema in the system prompt for a model without structured outputs', async () => {
    getSettings().set({ liveModels: [{ id: 'claude-opus-5-5', capabilities: { structured_outputs: { supported: false } } }] });
    const mock = useMock(scripts({ blocks: [{ text: `Sure:\n\`\`\`json\n${JSON.stringify(validPlan)}\n\`\`\`` }] }));
    const { data } = await callStructured({ kind: 'organize', model: 'claude-opus-5-5', system: 'Plan the work.', messages: [{ role: 'user', content: 'Plan.' }], schema: Plan });
    expect(data).toEqual(validPlan);
    const body = mock.messageRequests()[0].body!;
    expect(body.output_config).toEqual({ effort: 'high' });
    expect(body.system).toContain('Plan the work.');
    expect(body.system).toContain(JSON.stringify(toOutputSchema(Plan)));
  });
});
