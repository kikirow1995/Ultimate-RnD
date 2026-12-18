/**
 * Saving "Ask this document" conversations: one thread per document, created on the first
 * question. Every write runs in a transaction so concurrent saves can't lose messages.
 */
import { db } from '@/db/db';
import { uid } from '@/lib/utils';
import type { ChatThread, ID } from '@/types';
import { pruneReplay, type StoredMessage } from './history';

const threadsOf = (docId: ID) => db.chats.where('docId').equals(docId).toArray();

/** The document's conversation: the most recently updated one, if a restore brought in several. */
export async function findThread(docId: ID): Promise<ChatThread | undefined> {
  let latest: ChatThread | undefined;
  for (const thread of await threadsOf(docId)) if (!latest || thread.updatedAt > latest.updatedAt) latest = thread;
  return latest;
}

/** Append a question to the document's conversation. Returns the messages that came before it. */
export async function saveQuestion(docId: ID, question: StoredMessage): Promise<StoredMessage[]> {
  return db.transaction('rw', db.chats, async () => {
    const thread = await findThread(docId);
    const now = Date.now();
    if (!thread) {
      await db.chats.add({ id: uid('chat_'), docId, messages: [question], createdAt: now, updatedAt: now });
      return [];
    }
    await db.chats.update(thread.id, { messages: [...thread.messages, question], updatedAt: now });
    return thread.messages;
  });
}

/**
 * Save an answer right after its question. Returns false, saving nothing, when the question
 * is gone because the conversation was cleared in the meantime.
 */
export async function saveAnswer(docId: ID, questionId: ID, answer: StoredMessage): Promise<boolean> {
  return db.transaction('rw', db.chats, async () => {
    for (const thread of await threadsOf(docId)) {
      const at = thread.messages.findIndex((m) => m.id === questionId);
      if (at < 0) continue;
      const messages = pruneReplay([...thread.messages.slice(0, at + 1), answer, ...thread.messages.slice(at + 1)]);
      await db.chats.update(thread.id, { messages, updatedAt: Date.now() });
      return true;
    }
    return false;
  });
}

/** Stop replaying earlier answers as they were: from now on they are sent as plain text. */
export async function forgetReplay(docId: ID): Promise<void> {
  await db.transaction('rw', db.chats, async () => {
    for (const thread of await threadsOf(docId)) {
      const messages = thread.messages as StoredMessage[];
      if (!messages.some((m) => m.replayKey)) continue;
      await db.chats.update(thread.id, { messages: messages.map(({ replayKey: _replayKey, ...rest }) => rest) });
    }
  });
}

/** Delete the document's conversation. */
export async function deleteThreads(docId: ID): Promise<void> {
  await db.chats.where('docId').equals(docId).delete();
}
