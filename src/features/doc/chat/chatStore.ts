/**
 * The live side of "Ask this document": the answer being streamed, the last problem and the
 * unsent question, per document. Saved messages come from useDocChat; this store only holds
 * what is still in flight, so a question keeps streaming when the panel is closed.
 */
import { create } from 'zustand';
import { getApiKey } from '@/stores/apiKey';
import type { ID } from '@/types';

export interface PendingAnswer {
  question: string;
  webSearch: boolean;
  text: string;
  thinking: string;
  searches: string[];
  startedAt: number;
  /** Id of the saved answer; the live bubble stays until the thread shows it. */
  savedId?: ID;
}

export interface ChatProblem {
  kind: string;
  title: string;
  message: string;
  retryable: boolean;
  question: string;
  webSearch: boolean;
  at: number;
}

export interface DocChatState {
  pending: PendingAnswer | null;
  problem: ChatProblem | null;
  draft: string;
}

const EMPTY: DocChatState = { pending: null, problem: null, draft: '' };

export const useChatStore = create<{ byDoc: Record<ID, DocChatState> }>(() => ({ byDoc: {} }));

export function useDocChatState(docId: ID): DocChatState {
  return useChatStore((s) => s.byDoc[docId] ?? EMPTY);
}

function patch(docId: ID, fn: (cur: DocChatState) => Partial<DocChatState>): void {
  useChatStore.setState((st) => {
    const cur = st.byDoc[docId] ?? EMPTY;
    return { byDoc: { ...st.byDoc, [docId]: { ...cur, ...fn(cur) } } };
  });
}

const controllers = new Map<ID, AbortController>();

export const isAsking = (docId: ID): boolean => controllers.has(docId);

export function setDraft(docId: ID, draft: string): void {
  patch(docId, () => ({ draft }));
}

export function dismissProblem(docId: ID): void {
  patch(docId, () => ({ problem: null }));
}

/** The live bubble is no longer needed once the saved answer is in the thread. */
export function settlePending(docId: ID): void {
  patch(docId, () => ({ pending: null }));
}

export function stopAsking(docId: ID): void {
  controllers.get(docId)?.abort();
}

const NO_KEY: Omit<ChatProblem, 'question' | 'webSearch' | 'at'> = {
  kind: 'no_key',
  title: 'Connect your Claude account',
  message: 'Add your Claude API key in Settings to ask questions about your documents.',
  retryable: false,
};

/**
 * Ask a question. Streams into `pending`. A failed or stopped answer is saved to the thread
 * with its error; `problem` is for what never reached Claude (no account, a missing document).
 */
export async function askQuestion(docId: ID, question: string, webSearch: boolean): Promise<void> {
  const q = question.trim();
  if (!q || controllers.has(docId)) return;
  if (!getApiKey()) {
    // Keep the question in the box, ready to send once an account is connected.
    patch(docId, () => ({ draft: q, problem: { ...NO_KEY, question: q, webSearch, at: Date.now() } }));
    return;
  }
  const controller = new AbortController();
  controllers.set(docId, controller);
  patch(docId, () => ({ problem: null, draft: '', pending: { question: q, webSearch, text: '', thinking: '', searches: [], startedAt: Date.now() } }));

  // Stream deltas arrive many times a frame: fold them into one update per frame.
  let text = '';
  let thinking = '';
  let searches: string[] = [];
  let frame = 0;
  const flush = () => {
    frame = 0;
    patch(docId, (cur) => (cur.pending ? { pending: { ...cur.pending, text, thinking, searches } } : {}));
  };
  const schedule = () => {
    frame ||= requestAnimationFrame(flush);
  };

  try {
    const { askDocument } = await import('@/ai/chat');
    const saved = await askDocument({
      docId,
      question: q,
      webSearch,
      signal: controller.signal,
      onText: (d) => {
        text += d;
        schedule();
      },
      onThinking: (d) => {
        thinking += d;
        schedule();
      },
      onSearchQuery: (query) => {
        searches = [...searches, query];
        schedule();
      },
      // The request is being sent again: what streamed so far no longer counts.
      onRestart: () => {
        text = '';
        thinking = '';
        searches = [];
        schedule();
      },
    });
    cancelAnimationFrame(frame);
    flush();
    patch(docId, (cur) => (cur.pending ? { pending: { ...cur.pending, savedId: saved.id } } : {}));
  } catch (err) {
    cancelAnimationFrame(frame);
    const info = await import('@/ai/client')
      .then((m) => m.describeError(err))
      .catch(() => ({ kind: 'unknown', title: "Couldn't get an answer", message: 'Please try again.', retryable: true }));
    if (info.kind === 'aborted') patch(docId, () => ({ pending: null }));
    else
      patch(docId, () => ({
        pending: null,
        problem: {
          kind: info.kind,
          title: info.kind === 'unknown' ? "Couldn't get an answer" : info.title,
          message: info.message,
          retryable: info.retryable || info.kind === 'unknown',
          question: q,
          webSearch,
          at: Date.now(),
        },
      }));
  } finally {
    controllers.delete(docId);
  }
}
