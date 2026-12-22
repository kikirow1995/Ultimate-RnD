import { APIError } from '@anthropic-ai/sdk';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));

import { callClaude, callStructured, type CallOptions, type CallResult } from '@/ai/call';
import { askDocument, clearDocChat, suggestQuestions, useDocChat } from '@/ai/chat';
import { historyTurns, pruneReplay, renderAnswer, type StoredMessage } from '@/ai/features/chat/history';
import { chatSystem, normalizeQuestions } from '@/ai/features/chat/prompt';
import { db, kvGet } from '@/db/db';
import { useSettings } from '@/stores/settings';
import type { ChatThread, Doc } from '@/types';
import { deferred, doc, flush, resetDb, result, seed } from './a2-fixtures';

const claude = vi.mocked(callClaude);
const structured = vi.mocked(callStructured);

const LONG_TEXT = `## Findings\n\nSolar panel prices fell by 40% between 2020 and 2025 [1]. Battery storage is now cheaper than gas peaker plants in many markets [2], and installations doubled in two years. ${'More detail about grid storage and costs. '.repeat(8)}`;

function paper(extra: Partial<Doc> = {}): Doc {
  return doc('d1', undefined, {
    title: 'Solar outlook',
    content: LONG_TEXT,
    notes: 'My private note',
    sources: [
      { n: 1, url: 'https://example.com/prices', title: 'Price report' },
      { n: 2, url: 'https://example.org/storage', title: 'Storage study' },
    ],
    ...extra,
  });
}

/** A finished answer with a thinking block, as callClaude returns it. */
function answered(text: string, extra: Partial<CallResult> = {}): CallResult {
  return result(text, {
    content: [
      { type: 'thinking', thinking: 'Reasoning…', signature: 'sig' },
      { type: 'text', text },
    ],
    model: 'claude-utility-test',
    ...extra,
  });
}

async function thread(): Promise<ChatThread | undefined> {
  return db.chats.where('docId').equals('d1').first();
}

const optionsOf = (call: number): CallOptions => claude.mock.calls[call][0];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(async () => {
  await resetDb();
  claude.mockReset();
  structured.mockReset();
  useSettings.setState((s) => ({ defaults: { ...s.defaults, effort: 'max', models: { ...s.defaults.models, utility: 'claude-utility-test' } } }));
  await seed([], [paper()]);
});

describe('askDocument', () => {
  it('saves the question at once, streams the answer and saves it after the question', async () => {
    const pending = deferred<CallResult>();
    const streamed: string[] = [];
    claude.mockImplementation(async (o) => {
      o.onText?.('Prices fell ');
      o.onText?.('by 40% [1].');
      return pending.promise;
    });

    const asking = askDocument({ docId: 'd1', question: '  How much did prices fall?  ', onText: (t) => streamed.push(t) });
    await flush();
    await flush();
    const before = await thread();
    expect(before?.messages.map((m) => [m.role, m.text])).toEqual([['user', 'How much did prices fall?']]);
    expect(streamed.join('')).toBe('Prices fell by 40% [1].');

    pending.resolve(answered('Prices fell by 40% [1], not [9].'));
    const message = await asking;
    expect(message).toMatchObject({ role: 'assistant', model: 'claude-utility-test' });
    expect(message.text).toContain('[1]');
    expect(message.text).not.toContain('[9]');
    expect(message.error).toBeUndefined();
    expect(message.usage?.inputTokens).toBe(100);
    expect(message.blocks).toHaveLength(2);

    const after = await thread();
    expect(after?.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(after?.messages[1]).toEqual(message);
    expect((after?.messages[1] as StoredMessage).replayKey).toEqual(expect.any(String));
  });

  it('grounds the request in the document', async () => {
    claude.mockResolvedValue(answered('Answer.'));
    await askDocument({ docId: 'd1', question: 'What is this about?' });
    const o = optionsOf(0);
    expect(o).toMatchObject({ kind: 'chat', docId: 'd1', model: 'claude-utility-test', effort: 'high', web: undefined });
    expect(o.system).toContain('Solar panel prices fell by 40%');
    expect(o.system).toContain('[2] Storage study — https://example.org/storage');
    expect(o.system).not.toContain('My private note');
    expect(o.messages).toEqual([{ role: 'user', content: 'What is this about?' }]);
  });

  it('turns on web search when asked and links the cited pages', async () => {
    claude.mockResolvedValue(
      answered('', {
        content: [
          { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'solar 2026' } },
          { type: 'web_search_tool_result', tool_use_id: 's1', content: [] },
          { type: 'text', text: 'In 2026 ' },
          {
            type: 'text',
            text: 'prices kept falling',
            citations: [{ type: 'web_search_result_location', url: 'https://news.example.net/a_(b)', title: 'Solar news', cited_text: 'x' }],
          },
          { type: 'text', text: ' [3].' },
        ],
      }),
    );
    const message = await askDocument({ docId: 'd1', question: 'Any news?', webSearch: true });
    expect(optionsOf(0).web).toEqual({ search: { maxUses: 4 } });
    expect(message.text).toBe('In 2026 prices kept falling ([news.example.net](https://news.example.net/a_%28b%29)).');
    expect(message.sources).toEqual([{ url: 'https://news.example.net/a_(b)', title: 'Solar news' }]);
  });

  it('saves the error and the partial text when Claude fails, and still resolves', async () => {
    claude.mockImplementation(async (o) => {
      o.onText?.('Half an ans');
      throw new Error('The stream broke.');
    });
    const message = await askDocument({ docId: 'd1', question: 'Why?' });
    expect(message).toMatchObject({ role: 'assistant', text: 'Half an ans', error: 'The stream broke.' });
    expect(message.blocks).toBeUndefined();
    const saved = await thread();
    expect(saved?.messages.map((m) => [m.role, m.error])).toEqual([
      ['user', undefined],
      ['assistant', 'The stream broke.'],
    ]);
    expect((saved?.messages[1] as StoredMessage).replayKey).toBeUndefined();
  });

  it('says when the answer was stopped', async () => {
    claude.mockImplementation(async (o) => {
      o.onText?.('Partial [1] and [8]');
      throw new DOMException('Aborted', 'AbortError');
    });
    const message = await askDocument({ docId: 'd1', question: 'Stop me' });
    expect(message.error).toBe('Stopped before Claude finished.');
    expect(message.text).toBe('Partial [1] and');
  });

  it('forgets text streamed before a restart', async () => {
    claude.mockImplementation(async (o) => {
      o.onText?.('First try');
      o.onRestart?.();
      o.onText?.('Second');
      throw new Error('Failed again.');
    });
    const restarts = vi.fn();
    const message = await askDocument({ docId: 'd1', question: 'Retry?', onRestart: restarts });
    expect(message.text).toBe('Second');
    expect(restarts).toHaveBeenCalledTimes(1);
  });

  it('keeps a cut-off answer with a note, and explains refusals', async () => {
    claude.mockResolvedValueOnce(answered('A very long answer', { stopReason: 'max_tokens' }));
    const cut = await askDocument({ docId: 'd1', question: 'Tell me everything' });
    expect(cut.text).toBe('A very long answer');
    expect(cut.error).toMatch(/cut off/);

    claude.mockResolvedValueOnce(answered('', { refused: true, refusalCategory: 'cyber', stopReason: 'refusal' }));
    const refused = await askDocument({ docId: 'd1', question: 'Something risky' });
    expect(refused.error).toMatch(/cybersecurity safety checks/);

    claude.mockResolvedValueOnce(answered(''));
    const empty = await askDocument({ docId: 'd1', question: 'Hello?' });
    expect(empty.error).toMatch(/didn’t write an answer/);
  });

  it('rejects an empty question or a missing document without saving anything', async () => {
    await expect(askDocument({ docId: 'd1', question: '   ' })).rejects.toThrow('Type a question first.');
    await expect(askDocument({ docId: 'gone', question: 'Hi?' })).rejects.toThrow("isn’t available");
    await db.docs.update('d1', { deletedAt: 5 });
    await expect(askDocument({ docId: 'd1', question: 'Hi?' })).rejects.toThrow("isn’t available");
    expect(claude).not.toHaveBeenCalled();
    expect(await db.chats.count()).toBe(0);
  });

  it('does not bring a conversation back when it is cleared while Claude answers', async () => {
    const pending = deferred<CallResult>();
    claude.mockReturnValue(pending.promise);
    const asking = askDocument({ docId: 'd1', question: 'Slow one?' });
    await flush();
    await flush();
    expect(await db.chats.count()).toBe(1);
    await clearDocChat('d1');
    pending.resolve(answered('Done.'));
    expect((await asking).text).toBe('Done.');
    expect(await db.chats.count()).toBe(0);
  });
});

describe('askDocument: conversation history', () => {
  it('replays earlier answers with their reasoning while nothing has changed', async () => {
    claude.mockResolvedValueOnce(answered('First answer.')).mockResolvedValueOnce(answered('Second answer.'));
    await askDocument({ docId: 'd1', question: 'First?' });
    await askDocument({ docId: 'd1', question: 'Second?' });
    expect(optionsOf(1).messages).toEqual([
      { role: 'user', content: 'First?' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Reasoning…', signature: 'sig' },
          { type: 'text', text: 'First answer.' },
        ],
      },
      { role: 'user', content: 'Second?' },
    ]);
    expect((await thread())?.messages).toHaveLength(4);
  });

  it('sends earlier answers as text when the document or the tools changed, and skips failed ones', async () => {
    claude
      .mockResolvedValueOnce(answered('First answer.'))
      .mockRejectedValueOnce(new Error('Overloaded.'))
      .mockResolvedValueOnce(answered('Third answer.'))
      .mockResolvedValueOnce(answered('Fourth answer.'));
    await askDocument({ docId: 'd1', question: 'First?' });
    await askDocument({ docId: 'd1', question: 'Broken?' });
    await db.docs.update('d1', { content: `${LONG_TEXT}\n\nA new paragraph.` });
    await askDocument({ docId: 'd1', question: 'Third?' });
    expect(optionsOf(2).messages).toEqual([
      { role: 'user', content: 'First?' },
      { role: 'assistant', content: 'First answer.' },
      { role: 'user', content: 'Third?' },
    ]);

    await askDocument({ docId: 'd1', question: 'Fourth?', webSearch: true });
    expect(optionsOf(3).messages.map((t) => typeof t.content)).toEqual(['string', 'string', 'string', 'string', 'string']);
  });

  it('falls back to plain-text history when the API rejects the replayed reasoning', async () => {
    const rejected = APIError.generate(
      400,
      { type: 'error', error: { type: 'invalid_request_error', message: 'messages.1.content.0: Invalid `signature` in `thinking` block' } },
      undefined,
      new Headers(),
    );
    claude
      .mockResolvedValueOnce(answered('First answer.'))
      .mockRejectedValueOnce(rejected)
      .mockResolvedValueOnce(answered('Second answer.'))
      .mockResolvedValueOnce(answered('Third answer.'));
    const restarts = vi.fn();
    await askDocument({ docId: 'd1', question: 'First?' });
    const second = await askDocument({ docId: 'd1', question: 'Second?', onRestart: restarts });

    expect(second.text).toBe('Second answer.');
    expect(second.error).toBeUndefined();
    expect(restarts).toHaveBeenCalledTimes(1);
    expect(Array.isArray(optionsOf(1).messages[1].content)).toBe(true);
    expect(optionsOf(2).messages[1]).toEqual({ role: 'assistant', content: 'First answer.' });
    const saved = (await thread())?.messages as StoredMessage[];
    expect(saved.map((m) => !!m.replayKey)).toEqual([false, false, false, true]);

    await askDocument({ docId: 'd1', question: 'Third?' });
    expect(optionsOf(3).messages.map((t) => typeof t.content)).toEqual(['string', 'string', 'string', 'object', 'string']);
  });

  it('does not retry other rejected requests', async () => {
    const rejected = APIError.generate(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Bad thing' } }, undefined, new Headers());
    claude.mockRejectedValueOnce(rejected);
    const message = await askDocument({ docId: 'd1', question: 'First?' });
    expect(claude).toHaveBeenCalledTimes(1);
    expect(message.error).toBe("Claude couldn’t process this request: Bad thing");
  });
});

describe('historyTurns', () => {
  const exchange = (i: number, key = 'k', blocks = true): StoredMessage[] => [
    { id: `q${i}`, role: 'user', text: `Q${i}`, createdAt: i },
    { id: `a${i}`, role: 'assistant', text: `A${i}`, createdAt: i, replayKey: key, ...(blocks ? { blocks: [{ type: 'text', text: `A${i}` }] } : {}) },
  ];
  const kinds = (turns: ReturnType<typeof historyTurns>) => turns.filter((t) => t.role === 'assistant').map((t) => (typeof t.content === 'string' ? 't' : 'r'));

  it('replays the current window of six exchanges and sends older ones as text', () => {
    const five = Array.from({ length: 5 }, (_, i) => exchange(i)).flat();
    expect(kinds(historyTurns(five, 'k'))).toEqual(['r', 'r', 'r', 'r', 'r']);
    const seven = Array.from({ length: 7 }, (_, i) => exchange(i)).flat();
    expect(kinds(historyTurns(seven, 'k'))).toEqual(['t', 't', 't', 't', 't', 't', 'r']);
    expect(kinds(historyTurns(seven, undefined))).toEqual(['t', 't', 't', 't', 't', 't', 't']);
    expect(kinds(historyTurns([...exchange(0, 'other'), ...exchange(1), ...exchange(2, 'k', false)], 'k'))).toEqual(['t', 'r', 't']);
  });

  it('keeps the turns it sends append-only within a window', () => {
    const all = Array.from({ length: 11 }, (_, i) => exchange(i)).flat();
    const at = (n: number) => historyTurns(all.slice(0, n * 2), 'k');
    for (let n = 7; n < 11; n++) expect(at(n + 1).slice(0, at(n).length)).toEqual(at(n));
  });

  it('limits older history and skips unanswered or failed questions', () => {
    const many = Array.from({ length: 40 }, (_, i) => exchange(i)).flat();
    const turns = historyTurns(many, 'k');
    expect(turns.length).toBe(2 * 28);
    expect(turns[0]).toEqual({ role: 'user', content: 'Q12' });

    const messy: StoredMessage[] = [
      { id: 'q0', role: 'user', text: 'Unanswered', createdAt: 0 },
      ...exchange(1),
      { id: 'q2', role: 'user', text: 'Failed', createdAt: 2 },
      { id: 'a2', role: 'assistant', text: 'Part', error: 'Oops', createdAt: 2 },
    ];
    expect(historyTurns(messy, 'k').map((t) => t.role)).toEqual(['user', 'assistant']);
  });

  it('drops the raw blocks of answers that will only be sent as text again', () => {
    const seven = Array.from({ length: 7 }, (_, i) => exchange(i)).flat();
    const pruned = pruneReplay(seven);
    const answers = pruned.filter((m) => m.role === 'assistant');
    expect(answers.map((m) => [!!m.blocks, !!m.replayKey])).toEqual([...Array(6).fill([false, false]), [true, true]]);
    expect(historyTurns(pruned, 'k')).toEqual(historyTurns(seven, 'k'));
    const five = Array.from({ length: 5 }, (_, i) => exchange(i)).flat();
    expect(pruneReplay(five)).toEqual(five);
  });
});

describe('renderAnswer', () => {
  it('joins text blocks and links web pages once each', () => {
    const cite = (url: string) => ({ type: 'web_search_result_location', url, title: `Title ${url}`, cited_text: 'x' });
    const { text, sources } = renderAnswer(
      [
        { type: 'text', text: 'Alpha', citations: [cite('https://a.example.com/1'), cite('https://a.example.com/1')] },
        { type: 'text', text: ' and beta.\n', citations: [cite('https://b.example.com/x y')] },
        { type: 'server_tool_use', id: 's', name: 'web_search', input: {} },
        { type: 'text', text: 'Then [1][4].', citations: [cite('https://a.example.com/1?utm_source=z')] },
      ],
      new Set([1]),
    );
    expect(text).toBe(
      'Alpha ([a.example.com](https://a.example.com/1)) and beta. ([b.example.com](https://b.example.com/x%20y))\nThen [1]. ([a.example.com](https://a.example.com/1?utm_source=z))',
    );
    expect(sources.map((s) => s.url)).toEqual(['https://a.example.com/1', 'https://b.example.com/x%20y']);
  });
});

describe('prompts', () => {
  it('builds the system prompt without private notes', () => {
    const system = chatSystem(paper({ subtitle: 'Prices and storage', takeaways: ['Cheaper every year'] }), new Date('2026-12-18T10:00:00Z'));
    expect(system).toContain('Subtitle: Prices and storage');
    expect(system).toContain('- Cheaper every year');
    expect(system).toContain('2026-12-18');
    expect(system).not.toContain('My private note');
    expect(chatSystem(paper({ sources: [] }), new Date())).toContain('This document has no numbered sources.');
  });

  it('cleans suggested questions', () => {
    expect(
      normalizeQuestions(['1. What changed', '- "Why now?"', 'what changed?', '', 'x'.repeat(130), 'How much.', 'Who pays?', 'Fifth one?']),
    ).toEqual(['What changed?', 'Why now?', 'How much?', 'Who pays?']);
  });
});

describe('suggestQuestions', () => {
  it('asks once per version of the document and caches the answer', async () => {
    structured.mockResolvedValue({ data: { questions: ['What fell?', '2. Why storage', 'What fell?'] }, result: result('{}') } as never);
    expect(await suggestQuestions('d1')).toEqual(['What fell?', 'Why storage?']);
    expect(structured).toHaveBeenCalledWith(expect.objectContaining({ kind: 'chat', docId: 'd1', effort: 'low', schemaName: 'suggested_questions' }));
    expect(await suggestQuestions('d1')).toEqual(['What fell?', 'Why storage?']);
    expect(structured).toHaveBeenCalledTimes(1);

    await db.docs.update('d1', { content: `${LONG_TEXT} Updated.` });
    await suggestQuestions('d1');
    expect(structured).toHaveBeenCalledTimes(2);
  });

  it('skips short or missing documents and passes errors on', async () => {
    await db.docs.put(doc('short', undefined, { content: 'Just a line.' }));
    expect(await suggestQuestions('short')).toEqual([]);
    expect(await suggestQuestions('nope')).toEqual([]);
    expect(structured).not.toHaveBeenCalled();

    structured.mockRejectedValueOnce(new Error('No key'));
    await expect(suggestQuestions('d1')).rejects.toThrow('No key');
    structured.mockResolvedValueOnce({ data: { questions: [''] }, result: result('{}') } as never);
    expect(await suggestQuestions('d1')).toEqual([]);
    expect(await kvGet('chat.suggestions.d1')).toBeUndefined();
  });
});

describe('useDocChat', () => {
  it('shows an empty conversation, then live messages, then nothing after clearing', async () => {
    let latest: ChatThread | undefined;
    function Probe() {
      latest = useDocChat('d1');
      return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Probe)));
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(latest).toMatchObject({ id: '', docId: 'd1', messages: [] });

    claude.mockResolvedValue(answered('Live answer.'));
    await act(async () => {
      await askDocument({ docId: 'd1', question: 'Live?' });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(latest?.messages.map((m) => m.text)).toEqual(['Live?', 'Live answer.']);

    await act(async () => {
      await clearDocChat('d1');
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(latest?.messages).toEqual([]);
    await act(async () => root.unmount());
  });
});
