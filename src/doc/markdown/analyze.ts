/**
 * Splits a Research Markdown document into stable top-level chunks so the renderer can
 * memoise them: while the writer streams, only the last chunk changes, and finished
 * blocks (charts especially) never re-mount.
 *
 * Chunks break only where CommonMark itself starts a new top-level block (before ATX
 * headings, around unindented fenced blocks, and at blank lines between blocks once a
 * chunk is long), so rendering chunk by chunk gives the same result as rendering the
 * whole document. Document-wide constructs are handled here too: heading ids (exactly as
 * extractToc assigns them), footnotes and link reference definitions.
 */
import { headingIdFactory } from '../toc';
import { isBlockLang, scanFencedBlocks, type BlockLang } from '../spec';
import { containsMath, escapeDollars } from './dollars';

export interface DocChunk {
  /** Offset of the chunk in the (normalised) document; stable while streaming, used as key. */
  start: number;
  /** 1-based line of the chunk's first line in the document. */
  line: number;
  /** Markdown handed to the parser: dollars escaped, document definitions appended. */
  source: string;
  /** A lone top-level rich block, rendered without the Markdown pipeline. */
  block?: { lang: BlockLang; body: string; terminated: boolean };
  /** An unterminated fence whose opening line is still being written. */
  opening?: boolean;
  /** Heading ids keyed by chunk-relative line, serialised as "line:id" lines (memo friendly). */
  headings: string;
  needsMath: boolean;
  needsHighlight: boolean;
}

export interface FootnoteDef {
  /** Normalised label (lower case), as used in remark-gfm's footnote links. */
  id: string;
  /** Display number, by order of first reference. */
  n: number;
  text: string;
}

export interface DocModel {
  chunks: DocChunk[];
  footnotes: FootnoteDef[];
  needsMath: boolean;
  needsHighlight: boolean;
}

/** Above this many characters a chunk also breaks at blank lines between blocks. */
const SOFT_LIMIT = 1400;

const FENCE_OPEN_COL0 = /^(`{3,})([^`]*)$|^(~{3,})(.*)$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const MATH_OPEN = /^ {0,3}(\${2,})[^$]*$/;
const MATH_CLOSE = /^ {0,3}(\${2,})[ \t]*$/;
const FOOTNOTE_DEF = /^\[\^([^\]\n]+)\]:[ \t]?(.*)$/;
const LINK_DEF = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S/;
const FOOTNOTE_REF = /\[\^([^\]\s]+)\](?!:)/g;
const HIGHLIGHT_FENCE = /^[ \t>*+\-\d.)]*(?:`{3,}|~{3,})[ \t]*([^\s`{]+)/gm;

export const normalizeLabel = (label: string) => label.replace(/[\t\n\r ]+/g, ' ').trim().toLowerCase();

/**
 * Line (1-based) → heading id, computed exactly like extractToc (same regex, same fence
 * detection, every heading level consumes an id) so the TOC and the rendered ids agree.
 */
export function headingIdsByLine(markdown: string, prefix = 'h-'): Map<number, string> {
  const fences = scanFencedBlocks(markdown);
  const inFence = (offset: number) => fences.some((f) => offset >= f.start && offset < f.end);
  const nextId = headingIdFactory(prefix);
  const ids = new Map<number, string>();
  let line = 1;
  let cursor = 0;
  for (const m of markdown.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    const at = m.index ?? 0;
    for (; cursor < at; cursor++) if (markdown.charCodeAt(cursor) === 10) line++;
    if (inFence(at)) continue;
    ids.set(line, nextId(m[2]));
  }
  return ids;
}

interface RawChunk {
  start: number;
  line: number;
  end: number;
  fence?: { lang: string; terminated: boolean };
}

/** Find the top-level chunk boundaries. */
export function splitChunks(markdown: string, opts: { openTail?: boolean } = {}): RawChunk[] {
  const lines = markdown.split('\n');
  const chunks: RawChunk[] = [];
  let cur: RawChunk = { start: 0, line: 1, end: markdown.length };
  let curLen = 0;
  let hasContent = false;
  let fence: { char: string; len: number; top: boolean } | null = null;
  let mathLen = 0;
  let prevBlank = false;
  let inList = false;
  let afterTopFence = false;
  let offset = 0;

  const mathClosed = (from: number, len: number) => {
    for (let j = from; j < lines.length; j++) {
      const m = MATH_CLOSE.exec(lines[j]);
      if (m && m[1].length >= len) return true;
    }
    return false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const at = offset;
    offset += line.length + 1;

    if (fence) {
      const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (m && m[1][0] === fence.char && m[1].length >= fence.len) {
        if (fence.top && cur.fence) {
          cur.fence.terminated = true;
          afterTopFence = true;
        }
        fence = null;
      }
      curLen += line.length + 1;
      continue;
    }
    if (mathLen) {
      const m = MATH_CLOSE.exec(line);
      if (m && m[1].length >= mathLen) mathLen = 0;
      curLen += line.length + 1;
      continue;
    }
    if (/^\s*$/.test(line)) {
      prevBlank = true;
      curLen += line.length + 1;
      continue;
    }

    const indented = /^[ \t]/.test(line);
    const topFence = indented ? null : FENCE_OPEN_COL0.exec(line);
    const listItem = !indented && LIST_ITEM.test(line);
    const heading = !indented && HEADING.test(line);
    const split =
      afterTopFence || !!topFence || heading || (prevBlank && !indented && !(inList && listItem) && curLen > SOFT_LIMIT);
    if (split && hasContent) {
      cur.end = at;
      chunks.push(cur);
      cur = { start: at, line: i + 1, end: markdown.length };
      curLen = 0;
    }
    afterTopFence = false;
    hasContent = true;

    if (topFence) {
      const marker = topFence[1] ?? topFence[3];
      const lang = (topFence[2] ?? topFence[4] ?? '').trim().split(/\s+/)[0].toLowerCase();
      cur.fence = { lang, terminated: false };
      fence = { char: marker[0], len: marker.length, top: true };
    } else {
      const open = FENCE_OPEN.exec(line);
      const math = MATH_OPEN.exec(line);
      if (open) fence = { char: open[1][0], len: open[1].length, top: false };
      else if (math && (opts.openTail || mathClosed(i + 1, math[1].length))) mathLen = math[1].length;
    }

    if (!indented) {
      if (prevBlank || listItem) inList = listItem;
      else if (heading) inList = false;
    }
    prevBlank = false;
    curLen += line.length + 1;
  }
  if (hasContent) {
    cur.end = markdown.length;
    chunks.push(cur);
  }
  return chunks;
}

interface Definitions {
  /** Footnote and link reference definitions, appended to chunks so references resolve. */
  suffix: string;
  footnotes: Map<string, string>;
}

function collectDefinitions(markdown: string): Definitions {
  const footnotes = new Map<string, string>();
  const defs: string[] = [];
  const fences = scanFencedBlocks(markdown);
  const lines = markdown.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const at = offset;
    offset += lines[i].length + 1;
    if (fences.some((f) => at >= f.start && at < f.end)) continue;
    const fn = FOOTNOTE_DEF.exec(lines[i]);
    if (fn) {
      const body = [fn[2]];
      const raw = [lines[i]];
      while (i + 1 < lines.length && (/^( {2,}|\t)\S/.test(lines[i + 1]) || (/^\s*$/.test(lines[i + 1]) && /^( {2,}|\t)\S/.test(lines[i + 2] ?? '')))) {
        i++;
        offset += lines[i].length + 1;
        raw.push(lines[i]);
        body.push(lines[i].trim());
      }
      const id = normalizeLabel(fn[1]);
      if (!footnotes.has(id)) footnotes.set(id, body.join('\n').trim());
      defs.push(raw.join('\n'));
    } else if (LINK_DEF.test(lines[i])) {
      defs.push(lines[i]);
    }
  }
  return { suffix: defs.length ? `\n\n${defs.join('\n\n')}\n` : '', footnotes };
}

function orderFootnotes(markdown: string, defs: Map<string, string>): FootnoteDef[] {
  if (!defs.size) return [];
  const fences = scanFencedBlocks(markdown);
  const order: FootnoteDef[] = [];
  const seen = new Set<string>();
  for (const m of markdown.matchAll(FOOTNOTE_REF)) {
    const at = m.index ?? 0;
    if (fences.some((f) => at >= f.start && at < f.end)) continue;
    const id = normalizeLabel(m[1]);
    const text = defs.get(id);
    if (text === undefined || seen.has(id)) continue;
    seen.add(id);
    order.push({ id, n: order.length + 1, text });
  }
  return order;
}

function needsHighlight(text: string): boolean {
  for (const m of text.matchAll(HIGHLIGHT_FENCE)) {
    const lang = m[1].toLowerCase();
    if (lang !== 'math' && !isBlockLang(lang)) return true;
  }
  return false;
}

/* Escaping and scanning a chunk is pure; finished chunks hit this cache while streaming. */
const prepared = new Map<string, { escaped: string; math: boolean; highlight: boolean }>();

function prepare(text: string, openTail: boolean) {
  const key = (openTail ? '1' : '0') + text;
  let hit = prepared.get(key);
  if (!hit) {
    const escaped = escapeDollars(text, { openTail });
    hit = { escaped, math: containsMath(escaped), highlight: needsHighlight(text) };
    if (prepared.size > 400) prepared.clear();
    prepared.set(key, hit);
  }
  return hit;
}

/**
 * Analyse a document for rendering. `streaming` keeps an unterminated tail open (an
 * unclosed `$$` block stays maths, an unclosed rich block is "being built").
 */
export function analyzeDocument(content: string, opts: { idPrefix?: string; streaming?: boolean } = {}): DocModel {
  const markdown = content.replace(/\r\n?/g, '\n');
  const ids = headingIdsByLine(markdown, opts.idPrefix ?? 'h-');
  const defs = collectDefinitions(markdown);
  const suffix = escapeDollars(defs.suffix);
  const raw = splitChunks(markdown, { openTail: opts.streaming });
  const last = raw.length - 1;

  const chunks = raw.map((c, index): DocChunk => {
    const text = markdown.slice(c.start, c.end);
    // A trailing newline ends the chunk's last line; it does not start another one.
    const lineCount = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
    const headings: string[] = [];
    for (let l = 0; l < lineCount; l++) {
      const id = ids.get(c.line + l);
      if (id) headings.push(`${l + 1}:${id}`);
    }
    const tail = !!opts.streaming && index === last;
    const chunk: DocChunk = {
      start: c.start,
      line: c.line,
      source: '',
      headings: headings.join('\n'),
      needsMath: false,
      needsHighlight: false,
    };
    if (c.fence && isBlockLang(c.fence.lang)) {
      const fenced = scanFencedBlocks(text)[0];
      chunk.block = { lang: c.fence.lang, body: fenced?.body ?? '', terminated: c.fence.terminated };
      return chunk;
    }
    if (tail && c.fence && !c.fence.terminated && !text.includes('\n')) chunk.opening = true;
    const prep = prepare(text, tail);
    chunk.source = prep.escaped + (suffix && text.includes('[') ? suffix : '');
    chunk.needsMath = prep.math;
    chunk.needsHighlight = prep.highlight;
    return chunk;
  });

  return {
    chunks,
    footnotes: orderFootnotes(markdown, defs.footnotes),
    needsMath: chunks.some((c) => c.needsMath),
    needsHighlight: chunks.some((c) => c.needsHighlight),
  };
}
