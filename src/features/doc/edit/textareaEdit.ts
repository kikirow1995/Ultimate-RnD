import type { TextState } from '../logic/markdownEdits';

export const readState = (el: HTMLTextAreaElement): TextState => ({
  value: el.value,
  selectionStart: el.selectionStart,
  selectionEnd: el.selectionEnd,
});

/** The smallest range of `prev` that has to be replaced to turn it into `next`. */
export function diffRange(prev: string, next: string): { start: number; end: number; text: string } {
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  return { start, end: endPrev, text: next.slice(start, endNext) };
}

const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;

/**
 * Apply a toolbar edit to a textarea so it lands on the browser's undo stack (Cmd+Z works),
 * replacing only what changed. Falls back to setting the value when insertText is unavailable.
 */
export function applyToTextarea(el: HTMLTextAreaElement, next: TextState): void {
  const { start, end, text } = diffRange(el.value, next.value);
  el.focus({ preventScroll: true });
  el.setSelectionRange(start, end);
  let ok = false;
  try {
    ok = document.execCommand('insertText', false, text);
  } catch {
    ok = false;
  }
  if (!ok || el.value !== next.value) {
    valueSetter?.call(el, next.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(next.selectionStart, next.selectionEnd);
}
