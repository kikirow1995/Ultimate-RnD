/** "Ask this document": a chat grounded in one document, optionally with web search. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { callClaude, callStructured, type CallResult, type Turn, type WebTools } from '@/ai/call';
import { describeError, isAbortError, RefusalError } from '@/ai/client';
import { stripUnknownCitations } from '@/ai/research/citations';
import { isCutOff } from '@/ai/transport/blocks';
import { db, kvGet, kvSet } from '@/db/db';
import { uid } from '@/lib/utils';
import type { ChatMessage, ChatThread, Doc, ID } from '@/types';
import { historyTurns, renderAnswer, type StoredMessage } from './features/chat/history';
import { chatSystem, normalizeQuestions, SUGGEST_SYSTEM, suggestSchema, suggestUserContent } from './features/chat/prompt';
import { deleteThreads, findThread, forgetReplay, saveAnswer, saveQuestion } from './features/chat/store';
import { repairInvalidBlocks } from './features/shared/blocks';
import { cappedEffort, utilityModel } from './features/shared/config';
import { hashString, plainText } from './features/shared/text';

/** Room for reasoning plus a long answer. */
const MAX_TOKENS = 16000;
/** Web searches allowed per answer. */
const WEB_SEARCHES = 4;
/** Documents shorter than this (plain text) get no suggested questions. */
const SUGGEST_MIN_CHARS = 200;

/** The error saved on an answer the reader stopped (the panel shows it as their choice, not a failure). */
export const STOPPED = 'Stopped before Claude finished.';
const CUT_OFF = 'The answer was cut off because it got too long. Ask for a shorter answer, or about one part at a time.';
const NO_ANSWER = 'Claude didn’t write an answer. Try asking again.';

/**
 * The document's conversation, live. `undefined` while loading; a thread with no messages
 * (and an empty id) when nothing has been asked yet.
 */
export function useDocChat(docId: ID): ChatThread | undefined {
  const thread = useLiveQuery(async () => (await findThread(docId)) ?? null, [docId]);
  const empty = useMemo<ChatThread>(() => ({ id: '', docId, messages: [], createdAt: 0, updatedAt: 0 }), [docId]);
  if (thread === undefined || (thread && thread.docId !== docId)) return undefined;
  return thread ?? empty;
}

/** Delete the document's conversation. */
export async function clearDocChat(docId: ID): Promise<void> {
  await deleteThreads(docId);
}

interface AskOptions {
  docId: ID;
  question: string;
  webSearch?: boolean;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onThinking?: (delta: string) => void;
  onSearchQuery?: (query: string) => void;
  /** Everything streamed so far is void (the request is being sent again): clear it. */
  onRestart?: () => void;
}

/**
 * Send a question. The user message is saved immediately; the answer streams through
 * onText and is saved when complete (also on error, with `error` set).
 *
 * Resolves with the saved answer, including when Claude fails or the request is stopped
 * (then `error` says what happened and `text` holds whatever arrived). It rejects only when
 * the question is empty or the document is gone, and then nothing is saved. The streamed
 * text is raw: show the saved `text` once it resolves, which links the web pages it used.
 */
export async function askDocument(opts: AskOptions): Promise<ChatMessage> {
  const question = opts.question.trim();
  if (!question) throw new Error('Type a question first.');
  const doc = await db.docs.get(opts.docId);
  if (!doc || doc.deletedAt) throw new Error('This document isn’t available any more.');

  const asked: StoredMessage = { id: uid('m_'), role: 'user', text: question, createdAt: Date.now() };
  const earlier = await saveQuestion(doc.id, asked);
  const reply = await answerQuestion(doc, earlier, question, opts);
  await saveAnswer(doc.id, asked.id, reply);
  return reply;
}

async function answerQuestion(doc: Doc, earlier: StoredMessage[], question: string, opts: AskOptions): Promise<StoredMessage> {
  const model = utilityModel();
  const system = chatSystem(doc, new Date());
  const web: WebTools | undefined = opts.webSearch ? { search: { maxUses: WEB_SEARCHES } } : undefined;
  const replayKey = hashString(`${model}\n${web ? 'web search' : 'no tools'}\n${system}`);
  const docNumbers = new Set(doc.sources.map((s) => s.n));
  let partial = '';
  const restart = () => {
    partial = '';
    opts.onRestart?.();
  };
  const send = (history: Turn[]) =>
    callClaude({
      kind: 'chat',
      docId: doc.id,
      model,
      system,
      messages: [...history, { role: 'user', content: question }],
      maxTokens: MAX_TOKENS,
      effort: cappedEffort('high'),
      web,
      signal: opts.signal,
      onText: (delta) => {
        partial += delta;
        opts.onText?.(delta);
      },
      onThinking: opts.onThinking,
      onSearchQuery: opts.onSearchQuery,
      onRestart: restart,
    });

  try {
    const history = historyTurns(earlier, replayKey);
    let result: CallResult;
    try {
      result = await send(history);
    } catch (err) {
      // Replayed reasoning can be rejected (it is tied to the exact earlier conversation).
      // Send the earlier answers as plain text instead, now and from now on.
      if (!history.some((t) => typeof t.content !== 'string') || describeError(err).kind !== 'invalid_request') throw err;
      await forgetReplay(doc.id);
      restart();
      result = await send(historyTurns(earlier, undefined));
    }
    const answer = answerMessage(result, docNumbers, result.model === model ? replayKey : undefined);
    return answer.error ? answer : { ...answer, text: await withValidBlocks(answer.text, doc.id, opts.signal) };
  } catch (err) {
    const text = stripUnknownCitations(partial.trim(), docNumbers);
    const stopped = isAbortError(err) || !!opts.signal?.aborted;
    return { id: uid('m_'), role: 'assistant', text, error: stopped ? STOPPED : describeError(err).message, createdAt: Date.now() };
  }
}

/** Charts and other blocks in the answer, checked and mended like a document's. The answer itself is never lost to this. */
async function withValidBlocks(text: string, docId: ID, signal?: AbortSignal): Promise<string> {
  try {
    return (await repairInvalidBlocks(text, { kind: 'chat', docId, signal })).markdown.trim() || text;
  } catch {
    return text; // the renderer shows a small notice in place of a block it can't draw
  }
}

/** The saved form of a finished request; only complete answers keep their blocks for replay. */
function answerMessage(result: CallResult, docNumbers: ReadonlySet<number>, replayKey: string | undefined): StoredMessage {
  const { text, sources } = renderAnswer(result.content, docNumbers);
  const base: StoredMessage = {
    id: uid('m_'),
    role: 'assistant',
    text,
    ...(sources.length ? { sources } : {}),
    model: result.model,
    usage: result.usage,
    createdAt: Date.now(),
  };
  if (result.refused) return { ...base, error: describeError(new RefusalError(result.refusalCategory, result.model)).message };
  if (isCutOff(result.stopReason)) return { ...base, error: CUT_OFF };
  if (!text) return { ...base, error: NO_ANSWER };
  if (result.stopReason !== 'end_turn' && result.stopReason !== 'stop_sequence') return base;
  return { ...base, blocks: result.content, ...(replayKey ? { replayKey } : {}) };
}

interface SuggestCache {
  /** Fingerprint of the title and text the questions were written for. */
  fingerprint: string;
  questions: string[];
}

const suggestKey = (docId: ID) => `chat.suggestions.${docId}`;

/** Suggested starter questions for a document (cached on first use). */
export async function suggestQuestions(docId: ID, signal?: AbortSignal): Promise<string[]> {
  const doc = await db.docs.get(docId);
  if (!doc || doc.deletedAt || plainText(doc.content).length < SUGGEST_MIN_CHARS) return [];
  const fingerprint = hashString(`${doc.title}\n${doc.content}`);
  const cached = await kvGet<SuggestCache>(suggestKey(docId));
  if (cached?.fingerprint === fingerprint) return cached.questions;

  const { data } = await callStructured({
    kind: 'chat',
    docId,
    model: utilityModel(),
    system: SUGGEST_SYSTEM,
    messages: [{ role: 'user', content: suggestUserContent(doc) }],
    maxTokens: 4000,
    effort: 'low',
    signal,
    schema: suggestSchema,
    schemaName: 'suggested_questions',
  });
  const questions = normalizeQuestions(data.questions);
  if (questions.length) await kvSet(suggestKey(docId), { fingerprint, questions } satisfies SuggestCache);
  return questions;
}
