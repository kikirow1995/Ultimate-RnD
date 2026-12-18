import { describe, expect, it } from 'vitest';
import {
  insertBlock,
  insertLink,
  lineRange,
  toggleHeading,
  toggleList,
  toggleQuote,
  toggleWrap,
  type TextState,
} from '@/features/doc/logic/markdownEdits';
import { applyToTextarea, diffRange, readState } from '@/features/doc/edit/textareaEdit';

/** Build a state from text where "|" marks the caret, or "[" and "]" mark a selection. */
function at(marked: string): TextState {
  const caret = marked.indexOf('|');
  if (caret >= 0) {
    const value = marked.replace('|', '');
    return { value, selectionStart: caret, selectionEnd: caret };
  }
  const a = marked.indexOf('[');
  const b = marked.indexOf(']') - 1;
  return { value: marked.replace('[', '').replace(']', ''), selectionStart: a, selectionEnd: b };
}

/** The inverse of at(): render a state with its caret or selection marked. */
function show(s: TextState): string {
  const { value, selectionStart: a, selectionEnd: b } = s;
  if (a === b) return `${value.slice(0, a)}|${value.slice(a)}`;
  return `${value.slice(0, a)}[${value.slice(a, b)}]${value.slice(b)}`;
}

describe('toggleWrap', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(show(toggleWrap(at('a [word] b'), '**', 'bold text'))).toBe('a **[word]** b');
  });

  it('keeps surrounding spaces outside the markers', () => {
    expect(show(toggleWrap(at('a[ word ]b'), '**', 'bold text'))).toBe('a **[word]** b');
  });

  it('inserts a selected placeholder when nothing is selected', () => {
    expect(show(toggleWrap(at('Hello |'), '_', 'italic text'))).toBe('Hello _[italic text]_');
  });

  it('unwraps when the markers are just outside the selection', () => {
    expect(show(toggleWrap(at('a **[word]** b'), '**', 'bold text'))).toBe('a [word] b');
  });

  it('unwraps when the selection includes the markers', () => {
    expect(show(toggleWrap(at('a [**word**] b'), '**', 'bold text'))).toBe('a [word] b');
  });

  it('clamps an out-of-range selection', () => {
    const out = toggleWrap({ value: 'abc', selectionStart: -4, selectionEnd: 99 }, '`', 'code');
    expect(out.value).toBe('`abc`');
  });
});

describe('lineRange', () => {
  const text = 'one\ntwo\nthree';
  it('covers the whole line of a caret', () => {
    expect(lineRange(text, 5, 5)).toEqual({ start: 4, end: 7 });
  });
  it('covers every line a selection touches', () => {
    expect(lineRange(text, 1, 9)).toEqual({ start: 0, end: 13 });
  });
  it('does not include the next line when the selection ends after a newline', () => {
    expect(lineRange(text, 0, 4)).toEqual({ start: 0, end: 3 });
  });
});

describe('toggleHeading', () => {
  it('turns a line into a heading and keeps the caret in place', () => {
    expect(show(toggleHeading(at('Intro|'), 2))).toBe('## Intro|');
  });

  it('replaces a heading of another level', () => {
    expect(show(toggleHeading(at('### Intro|'), 2))).toBe('## Intro|');
  });

  it('removes the heading when it is already that level', () => {
    expect(show(toggleHeading(at('## Intro|'), 2))).toBe('Intro|');
  });

  it('works on several lines and leaves blank ones alone', () => {
    const out = toggleHeading(at('[a\n\nb]'), 3);
    expect(out.value).toBe('### a\n\n### b');
    expect(show(out)).toBe('[### a\n\n### b]');
  });
});

describe('toggleList', () => {
  it('bullets the selected lines', () => {
    expect(toggleList(at('[one\ntwo]'), false).value).toBe('- one\n- two');
  });

  it('numbers the lines in order, skipping blank ones', () => {
    expect(toggleList(at('[one\n\ntwo\nthree]'), true).value).toBe('1. one\n\n2. two\n3. three');
  });

  it('switches a bulleted list to a numbered one', () => {
    expect(toggleList(at('[- one\n* two]'), true).value).toBe('1. one\n2. two');
  });

  it('removes the list when every line already has it', () => {
    expect(toggleList(at('[1. one\n2) two]'), true).value).toBe('one\ntwo');
    expect(toggleList(at('[- one\n- two]'), false).value).toBe('one\ntwo');
  });

  it('keeps indentation', () => {
    expect(toggleList(at('[  nested]'), false).value).toBe('  - nested');
  });
});

describe('toggleQuote', () => {
  it('quotes lines, including blank lines between them', () => {
    expect(toggleQuote(at('[one\n\ntwo]')).value).toBe('> one\n>\n> two');
  });

  it('unquotes when every line is quoted', () => {
    expect(toggleQuote(at('[> one\n>two]')).value).toBe('one\ntwo');
  });
});

describe('insertLink', () => {
  const selected = (s: TextState) => s.value.slice(s.selectionStart, s.selectionEnd);

  it('links the selected text and selects the URL to replace', () => {
    const out = insertLink(at('see [the docs] now'));
    expect(out.value).toBe('see [the docs](https://) now');
    expect(selected(out)).toBe('https://');
  });

  it('uses a selected URL as the target and selects the text to replace', () => {
    const out = insertLink(at('[https://example.com]'));
    expect(out.value).toBe('[link text](https://example.com)');
    expect(selected(out)).toBe('link text');
  });

  it('inserts a placeholder link at the caret', () => {
    const out = insertLink(at('Go |'));
    expect(out.value).toBe('Go [link text](https://)');
    expect(selected(out)).toBe('link text');
  });
});

describe('insertBlock', () => {
  const block = '```chart\n{"type":"bar"}\n```';

  it('adds the block as its own paragraph after the current line', () => {
    const out = insertBlock(at('First para|graph\nSecond line'), block);
    expect(out.value).toBe(`First paragraph\n\n${block}\n\nSecond line`);
    expect(out.selectionStart).toBe(`First paragraph\n\n${block}\n\n`.length);
  });

  it('appends at the end with one trailing newline', () => {
    const out = insertBlock(at('Text|\n\n\n'), block);
    expect(out.value).toBe(`Text\n\n${block}\n`);
    expect(out.selectionStart).toBe(out.value.length);
  });

  it('fills an empty document', () => {
    expect(insertBlock(at('|'), `\n${block}\n`).value).toBe(`${block}\n`);
  });
});

describe('diffRange', () => {
  it('finds the smallest replaced range', () => {
    expect(diffRange('hello world', 'hello brave world')).toEqual({ start: 6, end: 6, text: 'brave ' });
    expect(diffRange('abcdef', 'abXYef')).toEqual({ start: 2, end: 4, text: 'XY' });
    expect(diffRange('abc', 'abc')).toEqual({ start: 3, end: 3, text: '' });
    expect(diffRange('aaa', 'aa')).toEqual({ start: 2, end: 3, text: '' });
  });

  it('turns prev into next when applied', () => {
    const pairs: [string, string][] = [
      ['', 'new'],
      ['**x**', 'x'],
      ['line\nline', 'line\n- line'],
      ['abab', 'ab'],
    ];
    for (const [prev, next] of pairs) {
      const { start, end, text } = diffRange(prev, next);
      expect(prev.slice(0, start) + text + prev.slice(end)).toBe(next);
    }
  });
});

describe('applyToTextarea', () => {
  it('updates the value and selection of a real textarea', () => {
    const el = document.createElement('textarea');
    document.body.append(el);
    el.value = 'make this bold';
    el.setSelectionRange(10, 14);
    const next = toggleWrap(readState(el), '**', 'bold text');
    let inputs = 0;
    el.addEventListener('input', () => inputs++);
    applyToTextarea(el, next);
    expect(el.value).toBe('make this **bold**');
    expect([el.selectionStart, el.selectionEnd]).toEqual([12, 16]);
    expect(inputs).toBeGreaterThan(0);
    el.remove();
  });
});
