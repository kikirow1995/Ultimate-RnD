// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
/** "Ask this document": a chat grounded in one document, optionally with web search. */
import type { ChatMessage, ChatThread, ID } from '@/types';

export function useDocChat(docId: ID): ChatThread | undefined {
  void docId;
  return undefined;
}

export async function clearDocChat(docId: ID): Promise<void> {
  void docId;
}

/**
 * Send a question. The user message is saved immediately; the answer streams through
 * onText and is saved when complete (also on error, with `error` set).
 */
export async function askDocument(opts: {
  docId: ID;
  question: string;
  webSearch?: boolean;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onThinking?: (delta: string) => void;
  onSearchQuery?: (query: string) => void;
}): Promise<ChatMessage> {
  void opts;
  throw new Error('not implemented');
}

/** Suggested starter questions for a document (cached on first use). */
export async function suggestQuestions(docId: ID, signal?: AbortSignal): Promise<string[]> {
  void docId;
  void signal;
  return [];
}
