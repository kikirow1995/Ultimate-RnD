/**
 * Turning a saved chat into API turns, and an API answer into a saved message.
 *
 * Earlier answers are replayed with their raw content blocks (thinking included) so the
 * model keeps its reasoning, but only while that is valid: the answer was written with the
 * same model, tools and system prompt (its `replayKey` matches), and the history before it is
 * sent exactly as it was then. To keep that true, the turns sent change only by appending:
 * every six exchanges the older ones are frozen as plain text and a new window starts.
 */
import type { Turn } from '@/ai/call';
import { stripUnknownCitations } from '@/ai/research/citations';
import { citationsOf, normalizeUrl, textSeparator } from '@/ai/transport/blocks';
import { domainOf, safeHref } from '@/lib/utils';
import type { ChatMessage } from '@/types';

/** A saved message plus what is needed to replay it later. */
export type StoredMessage = ChatMessage & {
  /** Fingerprint of the model, tools and system prompt the answer was written with. */
  replayKey?: string;
};

/** Exchanges per window: answers in the current window are replayed as they were. */
const WINDOW = 6;
/** Older exchanges sent (as plain text) before the window. */
const TEXT_HISTORY = 24;

interface Exchange {
  question: StoredMessage;
  answer: StoredMessage;
}

/** Questions with a successful answer right after them (failed or unanswered ones are skipped). */
function exchanges(messages: readonly StoredMessage[]): Exchange[] {
  const out: Exchange[] = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    const [q, a] = [messages[i], messages[i + 1]];
    if (q.role === 'user' && a.role === 'assistant' && !a.error && a.text.trim()) {
      out.push({ question: q, answer: a });
      i++;
    }
  }
  return out;
}

/**
 * The turns to send before a new question. With `replayKey` undefined every earlier answer
 * goes as plain text (used to recover when the API rejects replayed reasoning).
 */
export function historyTurns(messages: readonly StoredMessage[], replayKey: string | undefined): Turn[] {
  const all = exchanges(messages);
  const windowStart = all.length - (all.length % WINDOW);
  const turns: Turn[] = [];
  for (let i = Math.max(0, windowStart - TEXT_HISTORY); i < all.length; i++) {
    const { question, answer } = all[i];
    const blocks = answer.blocks as Record<string, unknown>[] | undefined;
    const raw = replayKey !== undefined && i >= windowStart && answer.replayKey === replayKey && !!blocks?.length;
    turns.push({ role: 'user', content: question.text });
    turns.push({ role: 'assistant', content: raw && blocks ? blocks : answer.text });
  }
  return turns;
}

/**
 * Answers before the current window are only ever sent as plain text again (the window only
 * moves forward), so their raw blocks are dropped to keep the saved conversation small.
 */
export function pruneReplay(messages: readonly StoredMessage[]): StoredMessage[] {
  const all = exchanges(messages);
  const stale = new Set(all.slice(0, all.length - (all.length % WINDOW)).map((e) => e.answer.id));
  return messages.map((m) => {
    if (!stale.has(m.id) || (!m.blocks && !m.replayKey)) return m;
    const { blocks: _blocks, replayKey: _replayKey, ...rest } = m;
    return rest;
  });
}

const linkUrl = (href: string) => href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');

/**
 * The answer as Markdown: text blocks joined in order, web citations turned into inline links
 * such as ([example.com](https://example.com/page)), and citation numbers that are not in the
 * document's source list removed. Also returns the cited web pages.
 */
export function renderAnswer(content: readonly Record<string, unknown>[], docSourceNumbers: ReadonlySet<number>): { text: string; sources: { url: string; title: string }[] } {
  let out = '';
  let prevType: unknown;
  const sources = new Map<string, { url: string; title: string }>();
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text) {
      let text = block.text;
      const links: string[] = [];
      for (const cite of citationsOf(block)) {
        const href = safeHref(cite.url);
        const key = normalizeUrl(cite.url);
        if (!href) continue;
        if (!sources.has(key)) sources.set(key, { url: href, title: cite.title });
        const link = `[${domainOf(href)}](${linkUrl(href)})`;
        if (!links.includes(link)) links.push(link);
      }
      if (links.length) {
        const at = text.length - (/\s*$/.exec(text)?.[0].length ?? 0);
        text = `${text.slice(0, at)} (${links.join(', ')})${text.slice(at)}`;
      }
      out += textSeparator(prevType, out) + text;
    }
    prevType = block.type;
  }
  return { text: stripUnknownCitations(out.trim(), docSourceNumbers), sources: [...sources.values()] };
}
