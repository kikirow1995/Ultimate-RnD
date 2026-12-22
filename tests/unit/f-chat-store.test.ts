import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@/types';
import { clearApiKey, setApiKey } from '@/stores/apiKey';
import {
  askQuestion,
  dismissProblem,
  isAsking,
  setDraft,
  settlePending,
  stopAsking,
  useChatStore,
} from '@/features/doc/chat/chatStore';

type AskOptions = {
  docId: string;
  question: string;
  webSearch?: boolean;
  signal?: AbortSignal;
  onText?: (d: string) => void;
  onThinking?: (d: string) => void;
  onSearchQuery?: (q: string) => void;
  onRestart?: () => void;
};

const askDocument = vi.fn<(opts: AskOptions) => Promise<ChatMessage>>();
vi.mock('@/ai/chat', () => ({ askDocument: (opts: AskOptions) => askDocument(opts) }));

const DOC = 'd_chat';
const state = () => useChatStore.getState().byDoc[DOC];
const answer = (text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'm_answer', role: 'assistant', text, createdAt: Date.now(), ...extra });

beforeEach(() => {
  useChatStore.setState({ byDoc: {} });
  askDocument.mockReset();
  setApiKey('test-key-not-real', false);
});

afterEach(() => {
  clearApiKey();
});

describe('askQuestion without an account', () => {
  it('keeps the question in the box and explains what to do', async () => {
    clearApiKey();
    await askQuestion(DOC, '  What does it cost?  ', true);
    expect(askDocument).not.toHaveBeenCalled();
    expect(state().draft).toBe('What does it cost?');
    expect(state().pending).toBeNull();
    expect(state().problem).toMatchObject({ kind: 'no_key', question: 'What does it cost?', webSearch: true, retryable: false });
  });
});

describe('askQuestion', () => {
  it('ignores an empty question', async () => {
    await askQuestion(DOC, '   ', false);
    expect(askDocument).not.toHaveBeenCalled();
    expect(state()).toBeUndefined();
  });

  it('streams text, thinking and searches, then points at the saved answer', async () => {
    askDocument.mockImplementation(async (opts) => {
      expect(opts).toMatchObject({ docId: DOC, question: 'Why?', webSearch: true });
      expect(isAsking(DOC)).toBe(true);
      expect(state().pending).toMatchObject({ question: 'Why?', text: '' });
      opts.onThinking?.('Let me check');
      opts.onSearchQuery?.('heat pump costs 2026');
      opts.onText?.('Because ');
      opts.onText?.('it is.');
      return answer('Because it is.');
    });
    setDraft(DOC, 'Why?');
    await askQuestion(DOC, 'Why?', true);
    expect(state().draft).toBe('');
    expect(state().problem).toBeNull();
    expect(state().pending).toMatchObject({
      text: 'Because it is.',
      thinking: 'Let me check',
      searches: ['heat pump costs 2026'],
      savedId: 'm_answer',
    });
    expect(isAsking(DOC)).toBe(false);
    settlePending(DOC);
    expect(state().pending).toBeNull();
  });

  it('drops what streamed before a restart', async () => {
    askDocument.mockImplementation(async (opts) => {
      opts.onText?.('A first try that');
      opts.onRestart?.();
      opts.onText?.('The real answer.');
      return answer('The real answer.');
    });
    await askQuestion(DOC, 'Again?', false);
    expect(state().pending?.text).toBe('The real answer.');
  });

  it('asks one question at a time per document', async () => {
    let finish: (m: ChatMessage) => void = () => {};
    askDocument.mockImplementation(() => new Promise<ChatMessage>((r) => (finish = r)));
    const first = askQuestion(DOC, 'One?', false);
    await vi.waitFor(() => expect(askDocument).toHaveBeenCalledTimes(1));
    await askQuestion(DOC, 'Two?', false);
    expect(askDocument).toHaveBeenCalledTimes(1);
    finish(answer('One.'));
    await first;
    expect(isAsking(DOC)).toBe(false);
  });

  it('stops an answer; the saved (partial) answer then comes from the thread', async () => {
    askDocument.mockImplementation(
      (opts) =>
        new Promise<ChatMessage>((resolve) => {
          opts.onText?.('Half an');
          opts.signal?.addEventListener('abort', () => resolve(answer('Half an', { error: 'Stopped before Claude finished.' })));
        }),
    );
    const run = askQuestion(DOC, 'Long one?', false);
    await vi.waitFor(() => expect(askDocument).toHaveBeenCalled());
    stopAsking(DOC);
    await run;
    expect(state().pending?.savedId).toBe('m_answer');
    expect(state().problem).toBeNull();
  });

  it('turns a failure that never reached the thread into a problem with a retry', async () => {
    askDocument.mockRejectedValue(new Error("This document isn’t available any more."));
    await askQuestion(DOC, 'Still there?', true);
    expect(state().pending).toBeNull();
    expect(state().problem).toMatchObject({
      title: "Couldn’t get an answer",
      message: "This document isn’t available any more.",
      retryable: true,
      question: 'Still there?',
      webSearch: true,
    });
    dismissProblem(DOC);
    expect(state().problem).toBeNull();
  });

  it('stays quiet when the request is cancelled', async () => {
    askDocument.mockRejectedValue(new DOMException('The user aborted a request.', 'AbortError'));
    await askQuestion(DOC, 'Cancel me', false);
    expect(state().pending).toBeNull();
    expect(state().problem).toBeNull();
  });
});
