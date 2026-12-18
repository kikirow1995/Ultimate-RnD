/**
 * Pure text transformations behind the Markdown editor's toolbar. Each takes the textarea's
 * value and selection and returns the new value and selection, so they are easy to test and
 * can be applied with one undoable edit.
 */

export interface TextState {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const clampState = (s: TextState): TextState => {
  const len = s.value.length;
  const a = Math.max(0, Math.min(len, s.selectionStart));
  const b = Math.max(a, Math.min(len, s.selectionEnd));
  return { value: s.value, selectionStart: a, selectionEnd: b };
};

/**
 * Wrap the selection in markers (bold, italic, code). Unwraps when the selection is already
 * wrapped. With nothing selected, inserts a placeholder and selects it.
 */
export function toggleWrap(state: TextState, marker: string, placeholder: string): TextState {
  const { value, selectionStart: a, selectionEnd: b } = clampState(state);
  const m = marker.length;
  const before = value.slice(Math.max(0, a - m), a);
  const after = value.slice(b, b + m);
  if (before === marker && after === marker) {
    return { value: value.slice(0, a - m) + value.slice(a, b) + value.slice(b + m), selectionStart: a - m, selectionEnd: b - m };
  }
  const selected = value.slice(a, b);
  if (selected.length >= 2 * m && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(m, selected.length - m);
    return { value: value.slice(0, a) + inner + value.slice(b), selectionStart: a, selectionEnd: a + inner.length };
  }
  // Keep surrounding spaces outside the markers ("**word** " not "**word **").
  const lead = selected.match(/^\s*/)?.[0].length ?? 0;
  const trail = selected.match(/\s*$/)?.[0].length ?? 0;
  const core = selected.slice(lead, selected.length - trail) || placeholder;
  const start = a + lead;
  const next = value.slice(0, start) + marker + core + marker + value.slice(b - trail);
  return { value: next, selectionStart: start + m, selectionEnd: start + m + core.length };
}

/** Start and end offsets of the full lines the selection touches. */
export function lineRange(value: string, a: number, b: number): { start: number; end: number } {
  const start = value.lastIndexOf('\n', a - 1) + 1;
  // A selection that ends right after a newline does not include the next line.
  const endAnchor = b > a && value[b - 1] === '\n' ? b - 1 : b;
  const nl = value.indexOf('\n', endAnchor);
  return { start, end: nl === -1 ? value.length : nl };
}

function mapLines(state: TextState, fn: (lines: string[]) => string[]): TextState {
  const { value, selectionStart: a, selectionEnd: b } = clampState(state);
  const { start, end } = lineRange(value, a, b);
  const block = value.slice(start, end);
  const next = fn(block.split('\n')).join('\n');
  const out = value.slice(0, start) + next + value.slice(end);
  // Keep a caret at the end of its line; select the whole block when several lines changed.
  if (a === b && !block.includes('\n')) {
    const caret = Math.max(start, Math.min(start + next.length, a + (next.length - block.length)));
    return { value: out, selectionStart: caret, selectionEnd: caret };
  }
  return { value: out, selectionStart: start, selectionEnd: start + next.length };
}

const HEADING_RE = /^(#{1,6})[ \t]+/;

/** Make the current line(s) a heading of `level`, or plain text when they already are. */
export function toggleHeading(state: TextState, level: 2 | 3): TextState {
  const marker = `${'#'.repeat(level)} `;
  return mapLines(state, (lines) => {
    const all = lines.every((l) => !l.trim() || l.startsWith(marker));
    return lines.map((l) => {
      if (!l.trim()) return l;
      const bare = l.replace(HEADING_RE, '');
      return all ? bare : marker + bare;
    });
  });
}

const BULLET_RE = /^(\s*)[-*+][ \t]+/;
const NUMBER_RE = /^(\s*)\d{1,9}[.)][ \t]+/;

/** Toggle a bulleted or numbered list on the selected lines. */
export function toggleList(state: TextState, ordered: boolean): TextState {
  const re = ordered ? NUMBER_RE : BULLET_RE;
  return mapLines(state, (lines) => {
    const content = lines.filter((l) => l.trim());
    const all = content.length > 0 && content.every((l) => re.test(l));
    let n = 0;
    return lines.map((l) => {
      if (!l.trim()) return l;
      if (all) return l.replace(re, '$1');
      const bare = l.replace(BULLET_RE, '$1').replace(NUMBER_RE, '$1');
      const indent = bare.match(/^\s*/)?.[0] ?? '';
      return `${indent}${ordered ? `${++n}.` : '-'} ${bare.slice(indent.length)}`;
    });
  });
}

/** Toggle a block quote on the selected lines. */
export function toggleQuote(state: TextState): TextState {
  return mapLines(state, (lines) => {
    const content = lines.filter((l) => l.trim());
    const all = content.length > 0 && content.every((l) => /^>\s?/.test(l));
    return lines.map((l) => (all ? l.replace(/^>\s?/, '') : l.trim() ? `> ${l}` : '>'));
  });
}

/** Turn the selection into a link; with no selection, insert one with its text selected. */
export function insertLink(state: TextState, url = 'https://'): TextState {
  const { value, selectionStart: a, selectionEnd: b } = clampState(state);
  const selected = value.slice(a, b).trim();
  const looksLikeUrl = /^https?:\/\/\S+$/i.test(selected);
  if (looksLikeUrl) {
    const text = 'link text';
    const next = `[${text}](${selected})`;
    return { value: value.slice(0, a) + next + value.slice(b), selectionStart: a + 1, selectionEnd: a + 1 + text.length };
  }
  const text = selected || 'link text';
  const next = `[${text}](${url})`;
  const out = value.slice(0, a) + next + value.slice(b);
  // Select the URL when the text came from the selection, otherwise the placeholder text.
  if (selected) {
    const urlStart = a + text.length + 3;
    return { value: out, selectionStart: urlStart, selectionEnd: urlStart + url.length };
  }
  return { value: out, selectionStart: a + 1, selectionEnd: a + 1 + text.length };
}

/**
 * Insert a block of Markdown (a rich block, callout or table) as its own paragraph at the
 * caret: blank lines around it, caret placed after it.
 */
export function insertBlock(state: TextState, block: string): TextState {
  const { value, selectionEnd } = clampState(state);
  // Never split a line: insert after the line the caret is on.
  const nl = value.indexOf('\n', selectionEnd);
  const at = value.slice(selectionEnd).trim() === '' ? value.length : nl === -1 ? value.length : nl;
  const head = value.slice(0, at).replace(/\s+$/, '');
  const tail = value.slice(at).replace(/^\s+/, '');
  const body = block.trim();
  const prefix = head ? `${head}\n\n` : '';
  const out = tail ? `${prefix}${body}\n\n${tail}` : `${prefix}${body}\n`;
  const caret = Math.min(out.length, prefix.length + body.length + (tail ? 2 : 1));
  return { value: out, selectionStart: caret, selectionEnd: caret };
}
