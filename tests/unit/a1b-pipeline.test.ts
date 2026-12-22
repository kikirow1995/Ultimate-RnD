import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn() }));

import type { CallOptions, CallResult } from '@/ai/call';
import { NoApiKeyError, RefusalError } from '@/ai/client';
import { isJobRunning, startResearch, waitForJob } from '@/ai/jobs';
import { KNOWLEDGE_NOTE } from '@/ai/research/document';
import { LENGTH_NOTE } from '@/ai/research/phases/write';
import { RESEARCHER_SYSTEM } from '@/ai/research/prompts/research';
import { db } from '@/db/db';
import { validateMermaidBlocks } from '@/doc/blocks/mermaidValidate';
import { createDoc, createFolder } from '@/db/repo';
import { scanFencedBlocks, validateBlocks, type BlockIssue } from '@/doc/spec';
import { clearApiKey } from '@/stores/apiKey';
import { useUI } from '@/stores/ui';
import { ROOT_ID, type Doc, type Job } from '@/types';
import {
  agentName,
  baseRequest,
  chartJson,
  claude,
  fence,
  PAGES,
  planData,
  researcherAnswer,
  resetWorld,
  result,
  sourceNumbers,
  structured,
  toastTitles,
  userText,
  type StructuredOptions,
} from './a1b-fixtures';

const mermaid = vi.mocked(validateMermaidBlocks);

interface Script {
  agents: number;
  researcher: (opts: CallOptions) => Promise<CallResult>;
  writer: (opts: CallOptions) => string;
  metadata: (opts: StructuredOptions) => unknown;
  repair: (opts: StructuredOptions) => unknown;
  factCheck: (opts: StructuredOptions) => unknown;
}

let script: Script;
let energyId: string;

function defaultDoc(opts: CallOptions): string {
  const n = sourceNumbers(opts);
  const m = n.get(PAGES.market.url);
  const o = n.get(PAGES.outlook.url);
  return [
    '# Grid batteries',
    '',
    `Grid batteries are scaling fast: capacity grew 25% in 2025 [${o}] and costs keep falling [${m}][${o}].`,
    '',
    '## Market',
    '',
    `${fence}chart`,
    chartJson(`Market statistics [${m}]`),
    fence,
    '',
    'An unsupported claim [42].',
    '',
    '## Sources',
    '',
    `- ${PAGES.market.url}`,
    '',
  ].join('\n');
}

function install(): void {
  claude.mockImplementation(async (opts) => {
    if (opts.kind === 'research') return script.researcher(opts);
    const text = script.writer(opts);
    opts.onText?.(text);
    return result(text);
  });
  structured.mockImplementation((async (opts: StructuredOptions) => {
    const data = (() => {
      switch (opts.schemaName) {
        case 'research_plan':
          return planData(script.agents);
        case 'document_metadata':
          return script.metadata(opts);
        case 'block_repair':
          return script.repair(opts);
        case 'fact_check':
          return script.factCheck(opts);
        default:
          throw new Error(`Unexpected structured call ${opts.schemaName}`);
      }
    })();
    return { data, result: result(JSON.stringify(data)) };
  }) as never);
}

beforeEach(async () => {
  await resetWorld();
  const energy = await createFolder({ name: 'Energy' });
  energyId = energy.id;
  await createDoc({ title: 'Old battery notes', folderId: energy.id, tags: ['energy'] });
  await createFolder({ name: 'Cooking' });
  mermaid.mockResolvedValue([]);
  script = {
    agents: 2,
    researcher: (opts) =>
      researcherAnswer(opts, agentName(opts) === 'Alpha' ? [PAGES.market, PAGES.outlook, PAGES.review] : [PAGES.outlook, PAGES.agency, PAGES.market]),
    writer: defaultDoc,
    metadata: () => ({
      title: 'Grid batteries: the 2026 picture.',
      subtitle: 'Costs, growth and risks',
      emoji: '⚡',
      summary: 'Capacity grew 25% in 2025 [1] while costs fell.',
      takeaways: ['Capacity grew 25% in 2025 [1].', 'Costs fell by a third [9].', '- Watch the new grid rules.'],
      tags: ['Energy', 'Batteries', '#storage'],
      placement: { action: 'existing', folderId: energyId, newPath: [], newEmojis: [], reason: 'It is about energy.' },
    }),
    repair: () => ({ body: '' }),
    factCheck: () => ({ assessment: 'Fine.', edits: [] }),
  };
  install();
});

async function run(over: Parameters<typeof baseRequest>[0] = {}): Promise<{ job: Job; doc: Doc | undefined }> {
  const id = await startResearch(baseRequest(over));
  const job = (await waitForJob(id))!;
  return { job, doc: job.docId ? await db.docs.get(job.docId) : undefined };
}

describe('a full research run', () => {
  it('plans, researches, writes, reviews and files a finished document', async () => {
    const id = await startResearch(baseRequest());
    expect(isJobRunning(id)).toBe(true);
    const job = (await waitForJob(id))!;
    expect(isJobRunning(id)).toBe(false);

    expect(job.status).toBe('done');
    expect(job.seen).toBe(false);
    expect(job.finishedAt).toBeGreaterThan(0);
    expect(job.draft).toBeUndefined();
    expect(job.agents.map((a) => a.status)).toEqual(['done', 'done']);
    expect(job.agents[0].findings).toMatch(/\[\d+\]/);
    expect(job.agents[0].searches[0]).toMatchObject({ query: 'Alpha search', results: 3 });
    expect(job.agents[0].usage?.requests).toBe(1);

    const doc = (await db.docs.get(job.docId!))!;
    expect(doc).toMatchObject({ kind: 'research', status: 'ready', folderId: energyId, emoji: '⚡' });
    expect(doc.title).toBe('Grid batteries: the 2026 picture');
    expect(doc.summary).toBe('Capacity grew 25% in 2025 while costs fell.');
    expect(doc.takeaways).toEqual(['Capacity grew 25% in 2025 [1].', 'Costs fell by a third.', 'Watch the new grid rules.']);
    expect(doc.tags).toEqual(['energy', 'batteries', 'storage']);
    expect(typeof doc.hue).toBe('number');

    // Sources: renumbered so the first citation is [1]; cited first, then the others.
    expect(doc.sources.map((s) => [s.url, s.n, s.cited])).toEqual([
      [PAGES.outlook.url, 1, true],
      [PAGES.market.url, 2, true],
      [PAGES.agency.url, 3, false],
      [PAGES.review.url, 4, false],
    ]);
    expect(doc.content).toContain('capacity grew 25% in 2025 [1] and costs keep falling [1, 2].');
    expect(doc.content).toContain('Market statistics [2]');
    expect(doc.content).not.toContain('[42]');
    expect(doc.content).not.toMatch(/^# /m);
    expect(doc.content).not.toContain('## Sources');
    expect(validateBlocks(doc.content)).toEqual([]);

    expect(doc.meta).toMatchObject({
      topic: 'Grid-scale batteries',
      templateId: 'auto',
      depth: 'standard',
      effort: 'high',
      agents: 2,
      webSearch: true,
      jobId: id,
    });
    expect(doc.meta?.usage?.requests).toBe(5);
    expect(doc.meta?.durationMs).toBeGreaterThanOrEqual(0);
    expect(toastTitles()).toContain('Research ready');
    expect(useUI.getState().toasts.find((t) => t.title === 'Research ready')?.action?.label).toBe('Open');
  });

  it('sends each role the right prompt and settings', async () => {
    await run({ webFetch: true, searchesPerAgent: 5 });
    const research = claude.mock.calls.map(([o]) => o).filter((o) => o.kind === 'research');
    expect(research).toHaveLength(2);
    for (const call of research) {
      expect(call.system).toBe(RESEARCHER_SYSTEM);
      expect(call.model).toBe('claude-sonnet-5-5');
      expect(call.web).toEqual({ search: { maxUses: 5 }, fetch: { maxUses: 3, maxContentTokens: 25_000 } });
      expect(call.maxTokens).toBe(64_000);
    }
    expect(userText(research[0])).toContain('Other agents');

    const writer = claude.mock.calls.map(([o]) => o).find((o) => o.kind === 'write')!;
    expect(writer.maxTokens).toBe(128_000);
    expect(writer.cache).toBe(false);
    expect(writer.web).toBeUndefined();
    expect(writer.model).toBe('claude-opus-5-5');
    expect(typeof writer.messages[0].content).toBe('string');
    expect(userText(writer)).toContain('<findings>');
    expect([...sourceNumbers(writer).keys()].sort()).toEqual([PAGES.agency.url, PAGES.market.url, PAGES.outlook.url].sort());

    const meta = structured.mock.calls.map(([o]) => o).find((o) => o.schemaName === 'document_metadata')!;
    expect(meta.model).toBe('claude-haiku-5-5');
    expect(meta.effort).toBe('medium');
    expect(userText(meta)).toContain('F2 | Energy | 1 doc: "Old battery notes"');
    expect(userText(meta)).not.toContain(energyId);
  });

  it('repairs invalid blocks and removes the ones it cannot fix', async () => {
    script.writer = (opts) => {
      const m = sourceNumbers(opts).get(PAGES.market.url);
      return [
        `Intro [${m}].`,
        '',
        `${fence}stats`,
        '{"items":[{"label":"Capacity"}]}',
        fence,
        '',
        `${fence}chart`,
        '{"type":"line", oops}',
        fence,
        '',
        `${fence}mermaid`,
        'graph TD; BROKEN',
        fence,
        '',
        'The end.',
      ].join('\n');
    };
    mermaid.mockImplementation(async (md: string) =>
      scanFencedBlocks(md).flatMap((b, index): BlockIssue[] =>
        b.lang === 'mermaid' && b.body.includes('BROKEN') ? [{ index, lang: 'mermaid', raw: b.body, error: 'Parse error', start: b.start, end: b.end }] : [],
      ),
    );
    script.repair = (opts) => {
      const text = userText(opts);
      if (text.includes('Block type: stats')) return { body: `${fence}json\n{"items":[{"label":"Capacity","value":"18 GWh [${'9'}]"}]}\n${fence}` };
      if (text.includes('Block type: mermaid')) return { body: 'graph TD\n  A --> B' };
      return { body: '' };
    };
    const { job, doc } = await run();
    expect(job.status).toBe('done');
    const blocks = scanFencedBlocks(doc!.content);
    expect(blocks.map((b) => b.lang)).toEqual(['stats', 'mermaid']);
    expect(blocks[0].body).toContain('"value":"18 GWh"');
    expect(blocks[1].body).toBe('graph TD\n  A --> B');
    expect(validateBlocks(doc!.content)).toEqual([]);
    expect(doc!.content).toContain('Intro [1].\n\n```stats');
    expect(doc!.content).toContain('```\n\nThe end.');
    const messages = job.log.map((l) => l.message);
    expect(messages).toContain('Fixed a set of key figures that had a formatting problem');
    expect(messages.some((m) => m.startsWith('Removed a chart'))).toBe(true);
    const repairs = structured.mock.calls.map(([o]) => o).filter((o) => o.schemaName === 'block_repair');
    expect(repairs).toHaveLength(3);
    expect(repairs.every((o) => o.model === 'claude-haiku-5-5' && o.effort === 'low')).toBe(true);
  });

  it('applies fact-check edits only when the text to replace is unique', async () => {
    script.factCheck = () => ({
      assessment: 'Two problems.',
      edits: [
        { find: 'capacity grew 25% in 2025', replace: 'capacity grew 24% in 2025', reason: 'The source says 24%.' },
        { find: 'capacity', replace: 'output', reason: 'Ambiguous edit' },
      ],
    });
    const { job, doc } = await run({ factCheck: true });
    expect(doc!.content).toContain('capacity grew 24% in 2025');
    expect(doc!.content).toContain('"title":"Installed capacity"');
    expect(job.log.map((l) => l.message)).toContain('Fact-check made 1 correction');
    const check = structured.mock.calls.map(([o]) => o).find((o) => o.schemaName === 'fact_check')!;
    expect(check.model).toBe('claude-opus-5-5');
    expect(userText(check)).toContain('<draft>');
    expect(check.effort).toBe('high');
  });

  it('lets the writer carry on when a draft reaches the length limit', async () => {
    const parts = ['Grid batteries grew quickly.\n\n## Market\n\nCapacity rose in ', '2025 across', ' every region.\n'];
    let pass = 0;
    const writer: CallOptions[] = [];
    const answer = (opts: CallOptions, stopReason: string) => {
      const text = parts[Math.min(pass++, 2)];
      writer.push({ ...opts, messages: [...opts.messages] });
      opts.onText?.(text);
      return result(text, { stopReason });
    };
    claude.mockImplementation(async (opts) => (opts.kind === 'research' ? script.researcher(opts) : answer(opts, pass < 2 ? 'max_tokens' : 'end_turn')));
    const { job, doc } = await run();
    expect(job.status).toBe('done');
    expect(writer).toHaveLength(3);
    expect(writer[1].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(userText(writer[1])).toContain('exactly where it stopped');
    expect(doc!.content).toContain('Capacity rose in 2025 across every region.');
    expect(doc!.content).not.toContain(LENGTH_NOTE);

    pass = 0;
    claude.mockImplementation(async (opts) => (opts.kind === 'research' ? script.researcher(opts) : answer(opts, 'max_tokens')));
    const cut = await run();
    expect(cut.doc!.content).toContain(LENGTH_NOTE);
    expect(cut.job.log.some((l) => l.level === 'warn' && l.message.includes('length limit'))).toBe(true);
  });

  it('never marks a run done when it was cancelled in another tab while saving', async () => {
    const metadata = script.metadata;
    script.metadata = (opts) => {
      void db.jobs.toCollection().modify({ status: 'cancelled' });
      return metadata(opts);
    };
    const { job, doc } = await run();
    expect(job.status).toBe('cancelled');
    expect(doc).toBeUndefined();
    expect((await db.docs.toArray()).map((d) => d.title)).toEqual(['Old battery notes']);
  });

  it('writes from model knowledge with a note when web search is off', async () => {
    script.researcher = async (opts) =>
      result(
        `## Findings report\n\n### Key findings\n- ${agentName(opts)}: capacity grew about a quarter in 2025, according to the IEA's 2025 outlook.\n- Pack costs kept falling, though the exact figures may be out of date.`,
      );
    script.writer = () => 'Grid batteries grew quickly in 2025.\n\n## Market\n\nMore detail.\n';
    const { job, doc } = await run({ webSearch: false });
    expect(job.status).toBe('done');
    const research = claude.mock.calls.map(([o]) => o).filter((o) => o.kind === 'research');
    expect(research.every((o) => o.web === undefined)).toBe(true);
    expect(doc!.content.startsWith(KNOWLEDGE_NOTE)).toBe(true);
    expect(doc!.sources).toEqual([]);
    expect(doc!.meta?.webSearch).toBe(false);
  });
});

describe('agents that run out of room', () => {
  const cutOff = (text: string, extra: Partial<CallResult> = {}) => result(text, { stopReason: 'max_tokens', ...extra });

  it('asks an agent for its report when it had not started it, and keeps the pages it had opened', async () => {
    const asked: CallOptions[] = [];
    script.researcher = async (opts) => {
      if (agentName(opts) !== '?') return cutOff('Still reading.', { content: (await researcherAnswer(opts, [PAGES.market])).content.slice(0, 2).concat({ type: 'text', text: 'Still reading about capacity.' }) });
      asked.push(opts);
      return researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
    };
    const { job } = await run();
    expect(job.status).toBe('done');
    expect(asked).toHaveLength(2);
    expect(userText(asked[0])).toContain('write your findings report now');
    expect(asked[0].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(asked[0].system).toBe(RESEARCHER_SYSTEM);
    expect(job.agents.every((a) => a.status === 'done')).toBe(true);
  });

  it('keeps a report that was cut off and says so to the writer', async () => {
    script.researcher = async (opts) => ({ ...(await researcherAnswer(opts, [PAGES.market])), stopReason: 'max_tokens' });
    await run();
    const writer = claude.mock.calls.map(([o]) => o).find((o) => o.kind === 'write')!;
    expect(userText(writer)).toContain('cut off by the length limit; later sections are missing');
  });

  it('tries again when the context window is full and there is no report', async () => {
    let calls = 0;
    script.researcher = async (opts) => {
      if (agentName(opts) === 'Beta') return researcherAnswer(opts, [PAGES.market]);
      calls++;
      return calls === 1 ? cutOff('Reading.', { stopReason: 'model_context_window_exceeded' }) : researcherAnswer(opts, [PAGES.outlook]);
    };
    const { job } = await run();
    expect(calls).toBe(2);
    expect(job.agents.map((a) => a.status)).toEqual(['done', 'done']);
  });
});

describe('agent failures', () => {
  it('carries on when one agent fails, and retries a transient failure once', async () => {
    let alphaCalls = 0;
    script.researcher = async (opts) => {
      if (agentName(opts) === 'Beta') throw new Error('Something broke');
      alphaCalls++;
      if (alphaCalls === 1) throw new TypeError('Failed to fetch');
      return researcherAnswer(opts, [PAGES.market, PAGES.outlook]);
    };
    const { job, doc } = await run();
    expect(job.status).toBe('done');
    expect(alphaCalls).toBe(2);
    expect(job.agents.map((a) => a.status)).toEqual(['done', 'error']);
    expect(job.agents[1].error).toBe('Something broke');
    expect(job.log.some((l) => l.level === 'warn' && l.message.startsWith('Alpha hit a problem'))).toBe(true);
    expect(doc).toBeDefined();
  });

  it('marks a declined agent and fails the job with a clear message when nobody produced findings', async () => {
    script.researcher = async (opts) => {
      if (agentName(opts) === 'Alpha') return result('', { refused: true });
      throw new TypeError('Failed to fetch');
    };
    const { job, doc } = await run();
    expect(doc).toBeUndefined();
    expect(job.status).toBe('error');
    expect(job.error).toBe("None of the research agents could finish. Check your internet connection and try again.");
    expect(job.agents.map((a) => a.status)).toEqual(['declined', 'error']);
    expect(claude.mock.calls.some(([o]) => o.kind === 'write')).toBe(false);
    const toast = useUI.getState().toasts.find((t) => t.tone === 'danger');
    expect(toast?.title).toContain("Couldn’t finish");
    expect(toast?.action?.label).toBe('Details');
  });

  it('fails with Claude’s refusal message when the planner declines', async () => {
    structured.mockImplementation((async (opts: StructuredOptions) => {
      if (opts.schemaName === 'research_plan') throw new RefusalError('cyber', 'claude-opus-5-5');
      throw new Error('unexpected');
    }) as never);
    const { job } = await run();
    expect(job.status).toBe('error');
    expect(job.error).toContain('cybersecurity safety checks');
    expect(structured).toHaveBeenCalledTimes(1);
  });

  it('keeps the document when the summary step fails, using simpler metadata', async () => {
    script.metadata = () => {
      throw new RefusalError(null, 'claude-haiku-5-5');
    };
    const { job, doc } = await run();
    expect(job.status).toBe('done');
    expect(doc!.title).toBe('Grid batteries in 2026');
    expect(doc!.summary).toBe('Grid batteries are scaling fast: capacity grew 25% in 2025 and costs keep falling.');
    const folders = await db.folders.toArray();
    expect(folders.find((f) => f.id === doc!.folderId)?.name).toBe('Research');
    expect(job.log.some((l) => l.message.startsWith("Couldn’t write the summary"))).toBe(true);
  });
});

describe('starting', () => {
  it('needs an API key', async () => {
    clearApiKey();
    await expect(startResearch(baseRequest())).rejects.toBeInstanceOf(NoApiKeyError);
    expect(await db.jobs.count()).toBe(0);
  });

  it('fills the request from defaults and keeps numbers in range', async () => {
    script.agents = 12;
    const id = await startResearch(
      baseRequest({ topic: '  Heat pumps  ', instructions: '   ', agents: 40, searchesPerAgent: 0, models: { lead: '', research: '', writer: '', utility: '' } }),
    );
    const job = (await waitForJob(id))!;
    expect(job.request.topic).toBe('Heat pumps');
    expect(job.request.instructions).toBeUndefined();
    expect(job.request.agents).toBe(12);
    expect(job.request.searchesPerAgent).toBe(1);
    expect(Object.values(job.request.models).every((m) => m.length > 0)).toBe(true);
    expect(job.plan?.agents).toHaveLength(12);
  });

  it('rejects an empty topic', async () => {
    await expect(startResearch(baseRequest({ topic: '  ' }))).rejects.toThrow('Add a topic');
  });
});

describe('filing', () => {
  it('creates a new folder path chosen by Claude, at most three levels deep', async () => {
    script.metadata = () => ({
      title: 'Batteries',
      subtitle: '',
      emoji: '🔋',
      summary: 'Summary.',
      takeaways: [],
      tags: ['energy'],
      placement: { action: 'new', folderId: energyId, newPath: ['Storage', 'Grid / Utility', 'Batteries', 'Too deep'], newEmojis: ['🗄️', 'x'], reason: 'New area.' },
    });
    const { doc } = await run();
    const folders = await db.folders.toArray();
    const byId = new Map(folders.map((f) => [f.id, f]));
    const leaf = byId.get(doc!.folderId)!;
    const mid = byId.get(leaf.parentId)!;
    const top = byId.get(mid.parentId)!;
    expect([top.name, mid.name, leaf.name]).toEqual(['Storage', 'Grid Utility', 'Batteries']);
    expect(top.parentId).toBe(energyId);
    expect(top.emoji).toBe('🗄️');
    expect(mid.emoji).toBeUndefined();
    expect([top, mid, leaf].every((f) => f.createdBy === 'ai')).toBe(true);
    expect(folders.some((f) => f.name === 'Too deep')).toBe(false);
  });

  it('understands the short folder refs from the library list, and says when one is unknown', async () => {
    const metadata = script.metadata;
    const choose = (folderId: string) => {
      script.metadata = (opts) => ({ ...(metadata(opts) as object), placement: { action: 'existing', folderId, newPath: [], newEmojis: [], reason: '' } });
    };
    choose('F2');
    expect((await run()).doc!.folderId).toBe(energyId);
    choose('F99');
    const lost = await run();
    expect((await db.folders.get(lost.doc!.folderId))?.name).toBe('Research');
    expect(lost.job.log.some((l) => l.message.includes('Couldn’t choose a folder'))).toBe(true);
  });

  it('files into the chosen folder, or the top level when it was deleted', async () => {
    const { doc } = await run({ destination: { mode: 'folder', folderId: energyId } });
    expect(doc!.folderId).toBe(energyId);
    const meta = structured.mock.calls.map(([o]) => o).find((o) => o.schemaName === 'document_metadata')!;
    expect(userText(meta)).not.toContain('<library>');

    await db.folders.update(energyId, { deletedAt: Date.now() });
    const second = await run({ destination: { mode: 'folder', folderId: energyId } });
    expect(second.doc!.folderId).toBe(ROOT_ID);
    expect(second.job.log.some((l) => l.message.includes('no longer exists'))).toBe(true);
  });

  it('creates the new folder the user named', async () => {
    const { doc } = await run({ destination: { mode: 'new-folder', parentId: energyId, name: ' Solar / storage ' } });
    const folder = (await db.folders.get(doc!.folderId))!;
    expect(folder).toMatchObject({ name: 'Solar storage', parentId: energyId, createdBy: 'user' });
  });
});
