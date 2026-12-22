/**
 * The interface's wording rules (docs/CONTRACTS.md, "Words and conventions in the interface"),
 * checked over the source: typographic quotes, "Bin" rather than "Trash", British dates and
 * numbers, and focus rings that use the token that stays visible in both themes.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const FILES = walk(join(ROOT, 'src')).map((path) => ({ rel: relative(ROOT, path).replaceAll('\\', '/'), code: readFileSync(path, 'utf8') }));

/** Text for Claude, code, CSS and test data: not interface wording. */
const NOT_INTERFACE = [
  /^src\/ai\/transport\/plan\.ts$/,
  /^src\/ai\/research\/prompts\//,
  /^src\/ai\/features\/[^/]+\/prompts?\.ts$/,
  /^src\/ai\/features\/organize\/(listing|refs)\.ts$/,
  /^src\/ai\/research\/schemas\.ts$/,
  /^src\/ai\/schema\.ts$/,
  /^src\/doc\/guide\.ts$/,
  /^src\/doc\/charts\/theme\.ts$/,
  /^src\/doc\/export\.ts$/,
  /^src\/dev\//,
];

interface Text {
  where: string;
  text: string;
  jsx?: boolean;
}

type Node = { type: string; [key: string]: unknown };
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
/** Attributes and keys whose strings are never read by a person. */
const CODE_ATTRS = /^(className|href|src|id|type|role|d|viewBox|htmlFor|key|style|rel|target)$/;
/** Looks like CSS classes, a selector, a regex or an expression rather than words. */
const isCode = (s: string) => /^[\w:\-[\]/.%#()!&>*@,= |'"~+$^\\{}<>?]+$/.test(s) && /(?:\[|=>|::|--|\bvar\(|\{|\\|&)/.test(s);

/** Every string, template and JSX text in a file that people may read. */
function texts(rel: string, code: string): Text[] {
  const out: Text[] = [];
  const line = (start: number) => `${rel}:${code.slice(0, start).split('\n').length}`;
  const visit = (n: Node, parent: Node | null) => {
    if (/^(Import|Export(All|Named)Declaration$)/.test(n.type) && n.source) return;
    if (n.type.startsWith('TS') && n.type !== 'TSAsExpression' && n.type !== 'TSSatisfiesExpression' && n.type !== 'TSNonNullExpression') return;
    // Instructions sent to Claude, kept beside their labels.
    if (n.type === 'Property' && isNode(n.key) && n.key.name === 'instruction') return;
    if (n.type === 'Literal' && typeof n.value === 'string') {
      const attr = parent?.type === 'JSXAttribute' && isNode(parent.name) ? String(parent.name.name) : '';
      if (!CODE_ATTRS.test(attr) && !isCode(n.value)) out.push({ where: line(n.start as number), text: n.value });
      return;
    }
    if (n.type === 'JSXText') {
      out.push({ where: line(n.start as number), text: String(n.value), jsx: true });
      return;
    }
    if (n.type === 'TemplateLiteral') {
      const text = (n.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('…');
      if (!isCode(text.replaceAll('…', 'x'))) out.push({ where: line(n.start as number), text });
      for (const e of n.expressions as Node[]) visit(e, n);
      return;
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === 'parent') continue;
      if (Array.isArray(v)) v.forEach((x) => isNode(x) && visit(x, n));
      else if (isNode(v)) visit(v, n);
    }
  };
  const ast = parseAst(code, { lang: rel.endsWith('.tsx') ? 'tsx' : 'ts' }) as unknown as Node;
  visit(ast, null);
  return out;
}

const INTERFACE = FILES.filter((f) => !NOT_INTERFACE.some((r) => r.test(f.rel))).flatMap((f) => texts(f.rel, f.code));
const offenders = (test: (text: string, t: Text) => boolean) => INTERFACE.filter((t) => test(t.text, t)).map((t) => `${t.where}  ${t.text.trim().replace(/\s+/g, ' ').slice(0, 120)}`);

describe('interface wording', () => {
  it('finds the interface text at all', () => {
    expect(INTERFACE.length).toBeGreaterThan(2000);
    expect(INTERFACE.some((t) => t.text.includes('The Bin is empty'))).toBe(true);
  });

  it('uses typographic apostrophes and quotation marks', () => {
    // Letters around it: "don't". A quoted word or phrase between spaces: the "best" one.
    expect(offenders((t) => /[A-Za-z0-9…]'(?=[A-Za-z])/.test(t) && !/[=;{}]/.test(t))).toEqual([]);
    expect(offenders((t) => /(^|[\s(])"[^"\n=:{}<>]*[A-Za-z][^"\n=:{}<>]*"(?=$|[\s.,;:!?)])/.test(t) && !/[={}<>]/.test(t))).toEqual([]);
  });

  it('says Bin, not Trash', () => {
    expect(offenders((t) => /\bTrash\b/.test(t) || /\b(the|in|to|from) trash\b/.test(t))).toEqual([]);
  });

  it('says document, not doc, and writes "for example" out', () => {
    expect(offenders((t) => /(^|[ …])docs?$/.test(t) && /\s/.test(t.trim()) && !/[/\\_]/.test(t))).toEqual([]);
    expect(offenders((t) => /\be\.g\./.test(t))).toEqual([]);
  });

  it('puts › between folder names', () => {
    // "3 / 12" and "$4 / $20" (JSX text and prices) are fine: this is about joined names.
    expect(offenders((t, { jsx }) => !jsx && (t === ' / ' || /…\s\/\s…/.test(t))).filter((o) => !o.includes('modelFormat'))).toEqual([]);
  });
});

describe('source conventions', () => {
  const lines = (test: RegExp, files = FILES) =>
    files.flatMap((f) => f.code.split('\n').flatMap((l, i) => (test.test(l) ? [`${f.rel}:${i + 1}  ${l.trim().slice(0, 120)}`] : [])));

  it('never formats dates or numbers in the device’s own locale', () => {
    expect(lines(/toLocale(Date|Time)?String\((\)|undefined|\[\])|Intl\.(NumberFormat|DateTimeFormat)\((\)|undefined|\[\])/)).toEqual([]);
  });

  it('draws focus rings with --focus-ring, never the raw accent', () => {
    expect(lines(/focus(-visible)?\]?:(outline|ring|border)-accent\b/)).toEqual([]);
  });
});
