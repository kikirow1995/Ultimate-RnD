import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui';
import { clearDocChat, useDocChat } from '@/ai/chat';
import { db } from '@/db/db';
import { updateDoc } from '@/db/repo';
import { withoutTitleHeading } from '@/doc/title';
import { confirmDialog, toast } from '@/stores/ui';
import type { ChatMessage, Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useLocalFlag } from '../hooks/useLocalFlag';
import { scrollToElement } from '../lib/dom';
import { addAnswer, undoWithToast } from '../lib/saveEdit';
import { answerSectionId } from '../logic/addAnswer';
import { appendToNotes } from '../logic/notes';
import { AskEmpty } from './AskEmpty';
import { AssistantBubble, LiveAnswer, ProblemCard, UserBubble } from './ChatBubbles';
import { ChatComposer } from './ChatComposer';
import { askQuestion, dismissProblem, setDraft, settlePending, stopAsking, useDocChatState } from './chatStore';

/** Allow for clock differences between "started" and the saved message's timestamp. */
const SLACK_MS = 2000;

/** The question asked just before message `index`, for Retry, Save to notes and Add to document. */
function questionBefore(messages: ChatMessage[], index: number): string | undefined {
  for (let i = index - 1; i >= 0; i--) if (messages[i].role === 'user') return messages[i].text;
  return undefined;
}

/**
 * "Ask this document": the thread, a live answer while it streams, problems with a way out,
 * and the composer. Used in the desktop drawer and the phone sheet.
 */
export function AskPanel({ doc, onCitation, autoFocus }: { doc: Doc; onCitation: (n: number) => void; autoFocus?: boolean }) {
  const ui = useDocUI();
  const thread = useDocChat(doc.id);
  const { pending, problem, draft } = useDocChatState(doc.id);
  const [webSearch, setWebSearch] = useLocalFlag('urnd-doc-ask-web', false);
  const messages = thread?.messages ?? [];
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const messagesRef = useRef(messages);
  useLayoutEffect(() => {
    messagesRef.current = messages;
  });

  const savedInThread = !!pending?.savedId && messages.some((m) => m.id === pending.savedId);
  useEffect(() => {
    if (savedInThread) settlePending(doc.id);
  }, [savedInThread, doc.id]);

  const live = pending && !savedInThread ? pending : null;
  const questionSaved = !!live && messages.some((m) => m.role === 'user' && m.text.trim() === live.question && m.createdAt >= live.startedAt - SLACK_MS);
  const last = messages.at(-1);
  const lastFailed = last?.role === 'assistant' && !!last.error;
  const showProblem = !!problem && !(lastFailed && last.createdAt >= problem.at - 60_000);
  const busy = !!live && !live.savedId;

  // Follow the answer as it streams, unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, live?.text, live?.searches.length, showProblem]);

  const ask = useCallback(
    (q: string) => {
      stick.current = true;
      void askQuestion(doc.id, q, webSearch);
    },
    [doc.id, webSearch],
  );

  const saveToNotes = useCallback(
    async (message: ChatMessage) => {
      try {
        const fresh = await db.docs.get(doc.id);
        const list = messagesRef.current;
        const at = list.findIndex((m) => m.id === message.id);
        const notes = appendToNotes(fresh?.notes, message.text.trim(), at >= 0 ? questionBefore(list, at) : undefined);
        await updateDoc(doc.id, { notes }, { touch: false });
        toast({ title: 'Saved to your notes', tone: 'success', action: { label: 'Open notes', onClick: () => ui.openPanel('notes') } });
      } catch {
        toast({ title: 'Couldn’t save to notes', description: 'Please try again.', tone: 'danger' });
      }
    },
    [doc.id, ui],
  );

  // Answers that are in the document as it is now, with the heading they are under.
  const inDoc = useMemo(() => {
    const page = { content: withoutTitleHeading(doc.content, doc.title), sources: doc.sources };
    return new Map(messages.flatMap((m, i) => (m.role === 'assistant' && m.text && !m.error ? [[m.id, answerSectionId(page, m, questionBefore(messages, i))] as const] : [])));
  }, [messages, doc.content, doc.title, doc.sources]);

  const addToDoc = useCallback(
    async (message: ChatMessage) => {
      const list = messagesRef.current;
      try {
        const edit = await addAnswer(doc.id, message, questionBefore(list, list.findIndex((m) => m.id === message.id)));
        if (!edit) throw new Error('The document is gone.');
        toast({ title: 'Added to the end of the document', tone: 'success', action: { label: 'Undo', onClick: () => void undoWithToast(doc.id, edit) } });
      } catch {
        toast({ title: 'Couldn’t add it to the document', description: 'Please try again.', tone: 'danger' });
      }
    },
    [doc.id],
  );
  const showInDoc = useCallback(
    (headingId: string) => {
      // Where the panel covers the page it has to go first, and hand focus back.
      const covered = !window.matchMedia('(min-width: 1280px)').matches;
      if (covered) ui.closePanel();
      window.setTimeout(() => scrollToElement(headingId), covered ? 80 : 0);
    },
    [ui],
  );

  const clear = async () => {
    const ok = await confirmDialog({ title: 'Clear this chat?', message: 'The questions and answers about this document will be deleted.', confirmLabel: 'Clear chat', danger: true });
    if (!ok) return;
    stopAsking(doc.id);
    dismissProblem(doc.id);
    try {
      await clearDocChat(doc.id);
    } catch {
      toast({ title: 'Couldn’t clear the chat', tone: 'danger' });
    }
  };

  // While the saved thread loads, show nothing rather than flashing the starter questions.
  const loading = thread === undefined && !live && !problem;
  const empty = !loading && !messages.length && !live && !problem;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={scrollRef}
        data-no-drag
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5"
      >
        {loading ? null : empty ? (
          <AskEmpty doc={doc} onPick={ask} />
        ) : (
          <div className="flex flex-col gap-5 pt-3 pb-6" aria-live="polite">
            {messages.length > 0 && (
              <div className="-mx-1 flex items-center justify-between gap-2">
                <p className="text-[12px] text-fg-faint">Answers use this document and its sources.</p>
                <Button size="xs" variant="ghost" icon={Trash2} onClick={() => void clear()}>
                  Clear
                </Button>
              </div>
            )}
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <UserBubble key={m.id} text={m.text} />
              ) : (
                <AssistantBubble
                  key={m.id}
                  message={m}
                  index={i}
                  sources={doc.sources}
                  onCitation={onCitation}
                  onSaveToNotes={saveToNotes}
                  onAddToDoc={addToDoc}
                  headingId={inDoc.get(m.id)}
                  onShowInDoc={showInDoc}
                  onRetry={m.error && i === messages.length - 1 && !busy ? () => ask(questionBefore(messages, i) ?? '') : undefined}
                />
              ),
            )}
            {live && (
              <>
                {!questionSaved && <UserBubble text={live.question} />}
                <LiveAnswer pending={live} sources={doc.sources} onCitation={onCitation} onStop={() => stopAsking(doc.id)} />
              </>
            )}
            {showProblem && problem && (
              <ProblemCard problem={problem} onDismiss={() => dismissProblem(doc.id)} onRetry={() => void askQuestion(doc.id, problem.question, problem.webSearch)} />
            )}
          </div>
        )}
      </div>
      <ChatComposer
        value={draft}
        onChange={(v) => setDraft(doc.id, v)}
        onSend={() => ask(draft)}
        onStop={() => stopAsking(doc.id)}
        busy={busy}
        webSearch={webSearch}
        onWebSearch={setWebSearch}
        autoFocus={autoFocus}
      />
    </div>
  );
}
