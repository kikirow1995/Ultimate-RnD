/**
 * State of one callClaude call across its HTTP requests (pause_turn continuations and
 * retries): turns stream events into CallHandlers callbacks and builds the CallResult.
 *
 * Streamed text matches the final `text` exactly: both use the same separator rule
 * (blocks.textSeparator) over the same blocks.
 */
import type { BetaMessage, BetaRawMessageStreamEvent } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { CallHandlers, CallResult } from '../call';
import { CitationReader, joinText, replayable, searchResultsOf, SourceList, textSeparator, type Block } from './blocks';
import { toBlocks } from './stream';

/** Call a consumer callback; a bug in UI code must not break a paid request. */
export function safeCall<A extends unknown[]>(fn: ((...args: A) => void) | undefined, ...args: A): void {
  if (!fn) return;
  try {
    fn(...args);
  } catch (err) {
    console.error('[ai] a call handler threw', err);
  }
}

/** Same model, ignoring a date suffix (claude-x-1-2 vs claude-x-1-2-20260101). */
function sameModel(a: string, b: string): boolean {
  const base = (id: string) => id.replace(/-\d{8}$/, '');
  return base(a) === base(b);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export class CallCollector {
  /** Blocks of the requests that completed, in order (all continuation rounds). */
  private readonly content: Block[] = [];
  private committedText = '';
  private committedThinking = '';
  /** Text and reasoning streamed so far, the in-flight request included. */
  private text = '';
  private thinking = '';
  /** Per request: block indexes that already streamed something, and whether anything was emitted. */
  private readonly startedBlocks = new Set<number>();
  private emitted = false;
  private sawFirstBlock = false;
  private readonly queries = new Map<string, string>();
  private servingModel: string;

  constructor(
    private readonly handlers: CallHandlers,
    requestedModel: string,
    private readonly fallbacksOn: boolean,
  ) {
    this.servingModel = requestedModel;
  }

  /** A new HTTP request starts (first try, retry or continuation). */
  beginRequest(): void {
    this.startedBlocks.clear();
    this.emitted = false;
    this.sawFirstBlock = false;
    this.text = this.committedText;
    this.thinking = this.committedThinking;
  }

  /**
   * The previous attempt failed after streaming output that is now void: tell the consumer
   * to clear it, then re-send what earlier, completed requests of this call produced.
   */
  restart(): void {
    if (!this.emitted) return;
    safeCall(this.handlers.onRestart);
    if (this.committedThinking) safeCall(this.handlers.onThinking, this.committedThinking);
    if (this.committedText) safeCall(this.handlers.onText, this.committedText);
  }

  onEvent = (event: BetaRawMessageStreamEvent, snapshot: BetaMessage): void => {
    switch (event.type) {
      case 'content_block_start': {
        const block = event.content_block;
        if (!this.sawFirstBlock) {
          this.sawFirstBlock = true;
          // Sticky routing: a later turn goes straight to the fallback model, with no fallback block.
          if (block.type !== 'fallback' && this.fallbacksOn && !sameModel(snapshot.model, this.servingModel))
            this.fallback(this.servingModel, snapshot.model);
        }
        if (block.type === 'fallback') this.fallback(block.from.model, block.to.model);
        else if (block.type === 'text' && block.text) this.addText(event.index, block.text, snapshot);
        else if (block.type === 'web_search_tool_result') {
          const results = searchResultsOf({ ...block });
          if (results.length) safeCall(this.handlers.onSearchResults, results, this.queries.get(block.tool_use_id));
        }
        break;
      }
      case 'content_block_delta':
        if (event.delta.type === 'text_delta') this.addText(event.index, event.delta.text, snapshot);
        else if (event.delta.type === 'thinking_delta') this.addThinking(event.index, event.delta.thinking);
        break;
      case 'content_block_stop': {
        const block = snapshot.content[event.index];
        if (block?.type !== 'server_tool_use' || !isRecord(block.input)) break;
        const { query, url } = block.input;
        if (block.name === 'web_search' && typeof query === 'string') {
          this.queries.set(block.id, query);
          safeCall(this.handlers.onSearchQuery, query);
        } else if (block.name === 'web_fetch' && typeof url === 'string') safeCall(this.handlers.onFetch, url);
        break;
      }
      default:
        break;
    }
  };

  private fallback(from: string, to: string): void {
    this.servingModel = to;
    safeCall(this.handlers.onFallback, from, to);
  }

  private addText(index: number, delta: string, snapshot: BetaMessage): void {
    if (!delta) return;
    let chunk = delta;
    if (!this.startedBlocks.has(index)) {
      this.startedBlocks.add(index);
      const prevType = index > 0 ? snapshot.content[index - 1]?.type : this.content[this.content.length - 1]?.type;
      chunk = textSeparator(prevType, this.text) + delta;
    }
    this.text += chunk;
    this.emitted = true;
    safeCall(this.handlers.onText, chunk);
  }

  private addThinking(index: number, delta: string): void {
    if (!delta) return;
    let chunk = delta;
    if (!this.startedBlocks.has(index)) {
      this.startedBlocks.add(index);
      if (this.thinking && !/\s$/.test(this.thinking)) chunk = `\n\n${delta}`;
    }
    this.thinking += chunk;
    this.emitted = true;
    safeCall(this.handlers.onThinking, chunk);
  }

  /** A request completed: keep its blocks for the result and for the next continuation. */
  commit(message: BetaMessage): void {
    this.content.push(...toBlocks(message.content));
    this.committedText = joinText(this.content);
    this.committedThinking = this.thinking;
  }

  /** The assistant turn to send back when continuing after pause_turn. */
  replayContent(): Block[] {
    return replayable(this.content);
  }

  /** The call's result (usage is added by the caller). A refusal voids partial output. */
  result(final: BetaMessage): Omit<CallResult, 'usage'> {
    const refused = final.stop_reason === 'refusal';
    const searchResults = new SourceList();
    const citations = new SourceList();
    const reader = new CitationReader();
    for (const block of this.content) {
      searchResultsOf(block).forEach((s) => searchResults.add(s));
      if (!refused) reader.read(block).forEach((s) => citations.add(s));
    }
    const category = refused ? final.stop_details?.category : undefined;
    return {
      text: refused ? '' : this.committedText,
      content: refused ? [] : replayable(this.content),
      citations: citations.list(),
      searchResults: searchResults.list(),
      stopReason: final.stop_reason ?? null,
      refused,
      ...(category ? { refusalCategory: category } : {}),
      model: final.model,
    };
  }
}
