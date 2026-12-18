import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));

import { callClaude, callStructured, type CallOptions } from '@/ai/call';
import { RefusalError } from '@/ai/client';
import { EDIT_PRESETS, editDocument } from '@/ai/edit';
import { bodyStream, SUMMARY_MARKER, splitReply } from '@/ai/features/edit/prompt';
import { findSection, keepSectionHeading, spliceSection } from '@/ai/features/edit/sections';
import { extractToc } from '@/doc/toc';
import { useSettings } from '@/stores/settings';
import type { Doc } from '@/types';
import { doc, result } from './a2-fixtures';

const claude = vi.mocked(callClaude);
const structured = vi.mocked(callStructured);

const CONTENT = `Intro text [1].

## Findings

Old findings [1].

### Detail

Old detail [2].

\`\`\`mermaid
flowchart LR
## Not a heading
\`\`\`

## Notes

First notes.

## Notes

Second notes [2].
`;

function paper(extra: Partial<Doc> = {}): Doc {
  return doc('d1', undefined, {
    title: 'Solar outlook',
    content: CONTENT,
    sources: [
      { n: 1, url: 'https://example.com/a', title: 'Report A' },
      { n: 2, url: 'https://example.com/b', title: 'Report B' },
    ],
    ...extra,
  });
}

/** Claude replies with `text`, streamed in small pieces. */
function replies(text: string, extra: Parameters<typeof result>[1] = {}) {
  claude.mockImplementation(async (o: CallOptions) => {
    for (let i = 0; i < text.length; i += 7) o.onText?.(text.slice(i, i + 7));
    return result(text, extra);
  });
}

const promptOf = () => String(claude.mock.calls[0][0].messages[0].content);

beforeEach(() => {
  claude.mockReset();
  structured.mockReset();
  useSettings.setState((s) => ({ defaults: { ...s.defaults, effort: 'max', models: { ...s.defaults.models, writer: 'claude-writer-test' } } }));
});

describe('EDIT_PRESETS', () => {
  it('offers eight to ten distinct presets', () => {
    expect(EDIT_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(EDIT_PRESETS.length).toBeLessThanOrEqual(10);
    expect(new Set(EDIT_PRESETS.map((p) => p.id)).size).toBe(EDIT_PRESETS.length);
    for (const p of EDIT_PRESETS) {
      expect(p.label.length).toBeGreaterThan(3);
      expect(p.label.length).toBeLessThan(26);
      expect(p.instruction.length).toBeGreaterThan(40);
    }
  });
});

describe('editDocument: whole document', () => {
  it('streams the new body without the summary line and returns the cleaned result', async () => {
    const streamed: string[] = [];
    replies(`Shorter intro [1] and [7].\n\n## Findings\n\nKept [2].\n\n${SUMMARY_MARKER} "Shortened the intro."`);
    const out = await editDocument({ doc: paper(), instruction: 'Make it shorter.', onText: (t) => streamed.push(t) });

    expect(streamed.join('')).toBe('Shorter intro [1] and [7].\n\n## Findings\n\nKept [2].');
    expect(out.summary).toBe('Shortened the intro.');
    expect(out.content).toContain('Shorter intro [1]');
    expect(out.content).not.toContain('[7]');
    expect(out.content).toContain('Kept [2].');
    expect(out.content.endsWith('\n')).toBe(true);

    const o = claude.mock.calls[0][0];
    expect(o).toMatchObject({ kind: 'edit', docId: 'd1', model: 'claude-writer-test', effort: 'high', maxTokens: 64000 });
    expect(o.system).toContain(SUMMARY_MARKER);
    expect(o.system).toContain('research_markdown_guide');
    expect(promptOf()).toContain('<document title="Solar outlook">');
    expect(promptOf()).toContain('[2] Report B — https://example.com/b');
    expect(promptOf()).toMatch(/<request>\nMake it shorter\.\n<\/request>/);
  });

  it('removes a wrapping fence, an added title and an added Sources section', async () => {
    replies(['```markdown', '# Solar outlook', '', 'New intro [1].', '', '## Sources', '', '1. Report A', '```', SUMMARY_MARKER, 'Tidied.'].join('\n'));
    const out = await editDocument({ doc: paper(), instruction: 'Tidy it' });
    expect(out.content).toBe('New intro [1].\n');
  });

  it('keeps a title heading and a references section the document already had', async () => {
    const own = paper({ content: '# My title\n\nBody.\n\n## References\n\n- A\n' });
    replies(`# My title\n\nNew body.\n\n## References\n\n- A\n${SUMMARY_MARKER} Rewrote the body.`);
    const out = await editDocument({ doc: own, instruction: 'Rewrite' });
    expect(out.content).toBe('# My title\n\nNew body.\n\n## References\n\n- A\n');
  });

  it('keeps citation numbers the original text used even when the source list lacks them', async () => {
    replies(`Claim [4] and [5].\n${SUMMARY_MARKER} Edited.`);
    const out = await editDocument({ doc: paper({ content: 'Claim [4].' }), instruction: 'Edit' });
    expect(out.content).toContain('[4]');
    expect(out.content).not.toContain('[5]');
  });

  it('writes a summary when Claude left it out', async () => {
    replies('Body only.');
    expect((await editDocument({ doc: paper(), instruction: 'Make it shorter.' })).summary).toBe('Edited the document: make it shorter.');
    expect((await editDocument({ doc: paper(), instruction: 'FAQ please' })).summary).toBe('Edited the document: FAQ please.');
  });
});

describe('editDocument: one section', () => {
  it('sends the section with the document as context and splices the result back in', async () => {
    replies(`## Findings\n\nNew findings [1] [9].\n\n${SUMMARY_MARKER} Rewrote the findings.`);
    const out = await editDocument({ doc: paper(), instruction: 'Rewrite the findings', sectionId: 'h-findings' });

    expect(promptOf()).toContain('<section_to_edit heading="Findings">\n## Findings\n\nOld findings [1].\n\n### Detail');
    expect(promptOf()).toContain('<document title="Solar outlook">');
    expect(out.summary).toBe('Rewrote the findings.');
    expect(out.content).toBe(
      'Intro text [1].\n\n## Findings\n\nNew findings [1].\n\n## Notes\n\nFirst notes.\n\n## Notes\n\nSecond notes [2].\n',
    );
  });

  it('uses the same ids as the table of contents, including repeated headings', async () => {
    const ids = extractToc(CONTENT).map((t) => t.id);
    expect(ids).toEqual(['h-findings', 'h-detail', 'h-notes', 'h-notes-2']);
    replies(`## Notes\n\nRewritten second notes [2].\n${SUMMARY_MARKER} Done.`);
    const out = await editDocument({ doc: paper(), instruction: 'Rewrite', sectionId: 'h-notes-2' });
    expect(out.content).toContain('## Notes\n\nFirst notes.\n\n## Notes\n\nRewritten second notes [2].\n');
    expect(out.content.match(/^## Notes$/gm)).toHaveLength(2);
  });

  it('edits a sub-section only, and leaves a heading inside a code block alone', async () => {
    replies(`New detail [2].\n${SUMMARY_MARKER} Done.`);
    const out = await editDocument({ doc: paper(), instruction: 'Rewrite', sectionId: 'h-detail' });
    expect(out.content).toContain('Old findings [1].\n\n### Detail\n\nNew detail [2].\n\n## Notes');
    expect(out.content).not.toContain('flowchart');
  });

  it('rejects a section that is not in the document', async () => {
    await expect(editDocument({ doc: paper(), instruction: 'Rewrite', sectionId: 'h-missing' })).rejects.toThrow("That section isn't in the document");
    expect(claude).not.toHaveBeenCalled();
  });
});

describe('editDocument: blocks and failures', () => {
  it('repairs an invalid block, or removes it when the repair fails', async () => {
    const valid = '{"items":[{"label":"Market","value":"$4bn"},{"label":"Players","value":"120"}]}';
    replies(`Intro.\n\n\`\`\`stats\n{"items": "oops"}\n\`\`\`\n\nMiddle.\n\n\`\`\`stats\n{"items": [\n\`\`\`\n\nEnd.\n${SUMMARY_MARKER} Added figures.`);
    structured.mockImplementation((async (o: { messages: { content: unknown }[] }) => {
      if (String(o.messages[0].content).includes('"oops"')) return { data: { body: valid }, result: result('{}') };
      throw new Error('Could not repair');
    }) as never);
    const out = await editDocument({ doc: paper({ content: 'Intro.' }), instruction: 'Add figures' });
    expect(out.content).toBe(`Intro.\n\n\`\`\`stats\n${valid}\n\`\`\`\n\nMiddle.\n\nEnd.\n`);
    expect(structured).toHaveBeenCalledTimes(2);
    expect(structured.mock.calls[0][0]).toMatchObject({ kind: 'edit', docId: 'd1' });
  });

  it('rejects cut-off, refused and empty replies', async () => {
    replies('Half a docu', { stopReason: 'max_tokens' });
    await expect(editDocument({ doc: paper(), instruction: 'Expand' })).rejects.toThrow(/too long to finish/);
    replies('', { refused: true, refusalCategory: 'bio', stopReason: 'refusal' });
    await expect(editDocument({ doc: paper(), instruction: 'Expand' })).rejects.toBeInstanceOf(RefusalError);
    replies(`\n${SUMMARY_MARKER} Nothing.`);
    await expect(editDocument({ doc: paper(), instruction: 'Expand' })).rejects.toThrow(/didn't send back any text/);
    replies(`## Findings\n${SUMMARY_MARKER} Nothing.`);
    await expect(editDocument({ doc: paper(), instruction: 'Expand', sectionId: 'h-findings' })).rejects.toThrow(/didn't send back any text/);
    await expect(editDocument({ doc: paper(), instruction: '  ' })).rejects.toThrow('Describe the change');
  });

  it('starts the stream again after a restart', async () => {
    const streamed: string[] = [];
    const restarts = vi.fn();
    claude.mockImplementation(async (o: CallOptions) => {
      o.onText?.('Old text <<<SUM');
      o.onRestart?.();
      o.onText?.(`New text\n${SUMMARY_MARKER} Done.`);
      return result(`New text\n${SUMMARY_MARKER} Done.`);
    });
    await editDocument({ doc: paper(), instruction: 'Edit', onText: (t) => streamed.push(t), onRestart: restarts });
    expect(streamed).toEqual(['Old text', 'New text']);
    expect(restarts).toHaveBeenCalledTimes(1);
  });
});

describe('edit helpers', () => {
  it('holds back anything that could be the start of the summary marker', () => {
    const seen: string[] = [];
    const s = bodyStream((t) => seen.push(t));
    for (const ch of `Body <b> text\n${SUMMARY_MARKER} Summary here.`) s.push(ch);
    expect(seen.join('')).toBe('Body <b> text');
  });

  it('splits the reply at the last marker', () => {
    expect(splitReply(`Body\n${SUMMARY_MARKER}  Did it.\nExtra`)).toEqual({ body: 'Body\n', summary: 'Did it.' });
    expect(splitReply('Body')).toEqual({ body: 'Body' });
    expect(splitReply(`Body\n${SUMMARY_MARKER}`)).toEqual({ body: 'Body\n' });
  });

  it('keeps the section heading at its level', () => {
    const section = findSection(CONTENT, 'h-findings');
    if (!section) throw new Error('section not found');
    expect(section).toMatchObject({ headingLine: '## Findings', title: 'Findings', level: 2 });
    expect(keepSectionHeading('# Findings\n\nText', section)).toBe('## Findings\n\nText');
    expect(keepSectionHeading('## Results\n\nText', section)).toBe('## Results\n\nText');
    expect(keepSectionHeading('### Sub\n\nText', section)).toBe('## Findings\n\n### Sub\n\nText');
    expect(keepSectionHeading('Text', section)).toBe('## Findings\n\nText');
    expect(findSection(CONTENT, 'findings')).toMatchObject({ title: 'Findings' });
    expect(spliceSection('## A\n\nx\n', { ...section, start: 0, end: 9 }, '## B\n\ny\n\n')).toBe('## B\n\ny\n');
  });
});
