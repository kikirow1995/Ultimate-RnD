/**
 * One streamed Messages API request through the SDK. Every request goes through the beta
 * endpoint (`client.beta.messages`), which serves the same API and also accepts the
 * server-side fallback parameters, so one set of types covers both cases.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageStreamParams,
  BetaRawMessageStreamEvent,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { Block } from './blocks';

export type StreamEventHandler = (event: BetaRawMessageStreamEvent, snapshot: BetaMessage) => void;

/** Filled while streaming, so a failed request still reports what it got (for usage). */
export interface StreamProgress {
  snapshot?: BetaMessage;
}

/**
 * Stream one request. `onEvent` runs synchronously for every event, after the SDK has
 * applied it to the snapshot, so `snapshot.content[event.index]` is the up-to-date block.
 * Resolves with the final message; rejects with the SDK's error (APIUserAbortError on abort).
 */
export async function streamMessage(
  client: Anthropic,
  params: BetaMessageStreamParams,
  signal: AbortSignal | undefined,
  onEvent: StreamEventHandler,
  progress: StreamProgress,
): Promise<BetaMessage> {
  const stream = client.beta.messages.stream(params, { signal });
  stream.on('streamEvent', (event, snapshot) => {
    progress.snapshot = snapshot;
    onEvent(event, snapshot);
  });
  return stream.finalMessage();
}

/** Content blocks as plain records (what CallResult exposes and callers replay). */
export function toBlocks(content: readonly BetaContentBlock[]): Block[] {
  return content.map((b): Block => ({ ...b }));
}
