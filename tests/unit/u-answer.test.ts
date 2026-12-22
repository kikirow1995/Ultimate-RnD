/** "Add to document": an answer from Ask becomes a section, and its web pages become numbered sources. */
import { beforeEach, describe, expect, it } from 'vitest';
import { renderAnswer } from '@/ai/features/chat/history';
import { db } from '@/db/db';
import { createDoc } from '@/db/repo';
import { extractToc } from '@/doc/toc';
import { addAnswer, undoEdit } from '@/features/doc/lib/saveEdit';
import { answerSectionId, withAnswer } from '@/features/doc/logic/addAnswer';
import type { ChatMessage, Doc, Source } from '@/types';

const source = (n: number, url: string, cited = true): Source => ({ n, url, title: `Page ${n}`, cited });
const base = (over: Partial<Doc> = {}): Pick<Doc, 'content' | 'sources'> => ({
  content: '## Costs\n\nPrices fell [1].\n',
  sources: [source(1, 'https://a.org/costs'), source(4, 'https://d.org/uncited', false)],
  ...over,
});
const answer = (text: string, sources?: ChatMessage['sources']) => ({ text, sources });

describe('an answer as a section', () => {
  it('goes at the end under its question, with its own headings below that', () => {
    const { content, sources } = withAnswer(base(), answer('# Short\n\nYes [1].\n\n## Why\n\n```md\n# not a heading\n```\n\n### Detail\n\nMore [4].'), ' Is it\n worth it? ');
    expect(content).toBe('## Costs\n\nPrices fell [1].\n\n## Is it worth it?\n\n### Short\n\nYes [1].\n\n#### Why\n\n```md\n# not a heading\n```\n\n##### Detail\n\nMore [4].\n');
    // A page that was only consulted is cited from now on.
    expect(sources.map((s) => [s.n, s.cited])).toEqual([[1, true], [4, true]]);
  });

  it('leaves headings alone that are low enough, and works for an empty note', () => {
    expect(withAnswer({ content: '', sources: [] }, answer('#### Fine\n\nText.'), 'Why?').content).toBe('## Why?\n\n#### Fine\n\nText.\n');
    expect(withAnswer({ content: '', sources: [] }, answer('Text.')).content).toBe('## Answer\n\nText.\n');
  });

  it('shows a question as it was typed, whatever is in it', () => {
    const { content } = withAnswer(base(), answer('It is.'), 'Is $5 * 2 [really] <b>10</b> in C#?');
    expect(extractToc(content).map((t) => t.text)).toEqual(['Costs', 'Is $5 * 2 [really] <b>10</b> in C#?']);
  });

  it('turns the web pages it used into numbered sources, and knows the ones that are there already', () => {
    // Made the way answers are, brackets in an address included.
    const cite = (url: string, title: string) => ({ type: 'web_search_result_location', url, title, cited_text: 'x' });
    const made = renderAnswer(
      [
        { type: 'text', text: 'Rates are 4%', citations: [cite('https://rates.org/uk_(2026)', 'UK rates'), cite('https://a.org/costs', 'Costs')] },
        { type: 'text', text: ', so it pays [1].\n\n```chart\n{"type":"bar","title":"Rates","data":[{"a":1}]}\n```', citations: [cite('https://rates.org/chart', 'Chart')] },
      ],
      new Set([1, 4]),
    );
    expect(made.text).toContain('([rates.org](https://rates.org/uk_%282026%29), [a.org](https://a.org/costs))');
    const { content, sources } = withAnswer(base(), made, 'Now?');
    expect(content).toContain('Rates are 4% [1, 5], so it pays [1].');
    expect(content).toContain('```\n\nSource: [6]\n');
    expect(content).not.toContain('](http');
    expect(sources.slice(2)).toEqual([
      { n: 5, url: 'https://rates.org/uk_(2026)', title: 'UK rates', site: 'rates.org', cited: true },
      { n: 6, url: 'https://rates.org/chart', title: 'Chart', site: 'rates.org', cited: true },
    ]);
  });

  it('keeps clear of the references an imported paper has of its own', () => {
    const paper = { content: 'As shown [1, 12].\n\n## References\n\n[1] Smith\n[12] Lee\n', sources: [] };
    const { content, sources } = withAnswer(paper, answer('Newer work agrees ([b.org](https://b.org/x)).', [{ url: 'https://b.org/x', title: 'B' }]), 'Still true?');
    expect(content).toContain('Newer work agrees [13].');
    expect(sources.map((s) => s.n)).toEqual([13]);
  });

  it('is recognised in the document until it is changed or removed', () => {
    const doc = base();
    const said = answer('Rates are 4% ([b.org](https://b.org/x)).', [{ url: 'https://b.org/x', title: 'B' }]);
    expect(answerSectionId(doc, said, 'Rates?')).toBeNull();
    const now = withAnswer(doc, said, 'Rates?');
    expect(answerSectionId(now, said, 'Rates?')).toBe('h-rates');
    expect(answerSectionId({ ...now, content: now.content.replace('4%', '5%') }, said, 'Rates?')).toBeNull();
  });
});

describe('saving it', () => {
  beforeEach(async () => {
    await Promise.all([db.docs.clear(), db.versions.clear()]);
  });

  it('keeps a version, and Undo takes the section and its sources out again', async () => {
    const doc = await createDoc({ title: 'Rates', ...base() });
    const message: ChatMessage = { id: 'm', role: 'assistant', text: 'Now 4% ([b.org](https://b.org/x)).', sources: [{ url: 'https://b.org/x', title: 'B' }], createdAt: 1 };
    const edit = (await addAnswer(doc.id, message, 'Rates now?'))!;
    const now = (await db.docs.get(doc.id))!;
    expect(now.content).toContain('## Rates now?\n\nNow 4% [5].');
    expect(now.sources).toHaveLength(3);
    expect((await db.versions.toArray()).map((v) => [v.reason, v.content])).toEqual([['Before adding an answer', doc.content]]);

    expect(await undoEdit(doc.id, edit)).toBe(true);
    expect(await db.docs.get(doc.id)).toMatchObject({ content: doc.content, sources: doc.sources });
    expect(await addAnswer('missing', message)).toBeNull();
  });
});
