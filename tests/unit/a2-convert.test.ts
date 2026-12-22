import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));
vi.mock('@/doc/blocks/mermaidValidate', () => ({ validateMermaidBlocks: vi.fn(async () => []) }));

import { callClaude, callStructured, type CallOptions, type CallResult } from '@/ai/call';
import { RefusalError } from '@/ai/client';
import { convertFileWithClaude } from '@/ai/convert';
import { CONTINUE_REQUEST, TRUNCATED_NOTE } from '@/ai/features/convert/prompt';
import { checkPdf, countPdfPages, MAX_BASE64_CHARS } from '@/ai/features/convert/pdf';
import { useSettings } from '@/stores/settings';
import { result } from './a2-fixtures';

const claude = vi.mocked(callClaude);
const structured = vi.mocked(callStructured);

function pdf(pages = 1, extra = ''): string {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
  const objects = Array.from({ length: Math.min(pages, 3) }, (_, i) => `${i + 3} 0 obj << /Type /Page /Parent 2 0 R >> endobj`).join('\n');
  return btoa(
    `%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R /Outlines 9 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [${kids}] /Count ${pages} >> endobj\n${objects}\n9 0 obj << /Type /Outlines /Count 900 >> endobj\n${extra}%%EOF`,
  );
}

const FILE = { name: 'Quarterly_report.pdf', mediaType: 'application/pdf' as const, base64: pdf(3) };

const meta = (extra: Record<string, unknown> = {}) => ({
  data: {
    docs: [{ ref: 'D1', title: 'Q3 2026 sales report.', emoji: '📈 extra', subtitle: ' Quarterly figures ', summary: 'Sales grew.', tags: ['#Sales', 'Finance', 'sales'], takeaways: [], ...extra }],
  },
  result: result('{}'),
});

/** Claude replies with these texts in turn (each streamed in one piece). */
function replies(...texts: (string | Partial<CallResult>)[]) {
  for (const t of texts) {
    claude.mockImplementationOnce(async (o: CallOptions) => {
      const r = typeof t === 'string' ? result(t) : result(t.text ?? '', t);
      o.onText?.(r.text);
      return r;
    });
  }
}

beforeEach(() => {
  claude.mockReset();
  structured.mockReset();
  useSettings.setState((s) => ({ defaults: { ...s.defaults, effort: 'max', models: { ...s.defaults.models, utility: 'claude-opus-5-5' } } }));
});

describe('convertFileWithClaude', () => {
  it('sends the PDF as a document block and returns the converted body with metadata', async () => {
    replies('# Quarterly report\n\n## Sales\n\nSales grew 12% [1].\n');
    structured.mockResolvedValueOnce(meta() as never);
    const out = await convertFileWithClaude({ ...FILE, base64: `data:application/pdf;base64,${FILE.base64.slice(0, 20)}\n${FILE.base64.slice(20)}` });

    expect(out).toEqual({
      title: 'Q3 2026 sales report',
      emoji: '📈',
      subtitle: 'Quarterly figures',
      summary: 'Sales grew.',
      tags: ['sales', 'finance'],
      content: '## Sales\n\nSales grew 12% [1].\n',
    });
    const o = claude.mock.calls[0][0];
    expect(o).toMatchObject({ kind: 'other', model: 'claude-opus-5-5', effort: 'medium', maxTokens: 128_000 });
    expect(o.system).toContain('research_markdown_guide');
    const blocks = o.messages[0].content as Record<string, unknown>[];
    expect(blocks[0]).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: FILE.base64 }, title: 'Quarterly_report.pdf' });
    expect(blocks[1]).toMatchObject({ type: 'text' });
    expect(String(blocks[1].text)).toContain('Quarterly_report.pdf');
    expect(structured.mock.calls[0][0]).toMatchObject({ kind: 'finalize', schemaName: 'document_metadata', effort: 'low' });
    expect(String(structured.mock.calls[0][0].messages[0].content)).toContain('Current title: Quarterly report');
  });

  it('continues when the output hits the length limit', async () => {
    const streamed: string[] = [];
    replies({ text: '## Part one\n\nThe first sen', stopReason: 'max_tokens' }, 'tence ends here.');
    structured.mockResolvedValueOnce(meta() as never);
    const out = await convertFileWithClaude(FILE, { onText: (t) => streamed.push(t) });
    expect(out.content).toBe('## Part one\n\nThe first sentence ends here.\n');
    expect(streamed.join('')).toBe('## Part one\n\nThe first sentence ends here.');
    const second = claude.mock.calls[1][0].messages;
    expect(second).toHaveLength(3);
    expect(second[1]).toEqual({ role: 'assistant', content: [{ type: 'text', text: '## Part one\n\nThe first sen' }] });
    expect(second[2]).toEqual({ role: 'user', content: CONTINUE_REQUEST });
  });

  it('stops after a few continuations and notes that the end is missing', async () => {
    const cut = { stopReason: 'max_tokens' } as const;
    replies({ text: 'One. ', ...cut }, { text: 'Two. ', ...cut }, { text: 'Three. ', ...cut }, { text: 'Four.', ...cut });
    structured.mockResolvedValueOnce(meta() as never);
    const out = await convertFileWithClaude(FILE);
    expect(claude).toHaveBeenCalledTimes(4);
    expect(out.content).toBe(`One. Two. Three. Four.\n\n${TRUNCATED_NOTE}\n`);
  });

  it('sends finished parts again after a restart', async () => {
    const streamed: string[] = [];
    const restarts = vi.fn();
    replies({ text: 'Part one. ', stopReason: 'max_tokens' });
    claude.mockImplementationOnce(async (o: CallOptions) => {
      o.onText?.('Broken');
      o.onRestart?.();
      o.onText?.('Part two.');
      return result('Part two.');
    });
    structured.mockResolvedValueOnce(meta() as never);
    await convertFileWithClaude(FILE, { onText: (t) => streamed.push(t), onRestart: () => (restarts(), streamed.splice(0)) });
    expect(restarts).toHaveBeenCalledTimes(1);
    expect(streamed.join('')).toBe('Part one. Part two.');
  });

  it('falls back to the heading or the file name when the metadata step fails', async () => {
    replies('# Annual review 2026\n\nBody text.');
    structured.mockRejectedValueOnce(new Error('Overloaded'));
    expect(await convertFileWithClaude(FILE)).toEqual({ title: 'Annual review 2026', tags: [], content: 'Body text.\n' });

    replies('# Untitled\n\nBody text.');
    structured.mockResolvedValueOnce(meta({ title: 'Document' }) as never);
    expect((await convertFileWithClaude(FILE)).title).toBe('Quarterly report');
  });

  it('passes a stop on instead of falling back', async () => {
    replies('Body text.');
    structured.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
    await expect(convertFileWithClaude(FILE)).rejects.toThrow('Aborted');
  });

  it('removes a block that is still invalid after a repair attempt', async () => {
    replies('Intro.\n\n```chart\n{"type": "bar"\n```\n\nOutro.');
    structured.mockRejectedValueOnce(new Error('Could not repair')).mockResolvedValueOnce(meta() as never);
    expect((await convertFileWithClaude(FILE)).content).toBe('Intro.\n\nOutro.\n');
  });

  it('rejects refusals and empty output', async () => {
    replies({ refused: true, refusalCategory: 'cyber', stopReason: 'refusal' });
    await expect(convertFileWithClaude(FILE)).rejects.toBeInstanceOf(RefusalError);
    replies('  \n');
    await expect(convertFileWithClaude(FILE)).rejects.toThrow("Claude couldn’t find any text in this PDF.");
    expect(structured).not.toHaveBeenCalled();
  });

  it('refuses files Claude cannot take before sending anything', async () => {
    await expect(convertFileWithClaude({ ...FILE, base64: '' })).rejects.toThrow('This file is empty.');
    await expect(convertFileWithClaude({ ...FILE, base64: 'A'.repeat(MAX_BASE64_CHARS + 4) })).rejects.toThrow(/too big to send to Claude: about 23 MB/);
    await expect(convertFileWithClaude({ ...FILE, base64: '***' })).rejects.toThrow("This file couldn’t be read");
    await expect(convertFileWithClaude({ ...FILE, base64: btoa('Just some text') })).rejects.toThrow("This file isn’t a PDF");
    await expect(convertFileWithClaude({ ...FILE, base64: pdf(700) })).rejects.toThrow('This PDF has 700 pages, and Claude can read up to 600 at a time.');
    useSettings.setState((s) => ({ defaults: { ...s.defaults, models: { ...s.defaults.models, utility: 'claude-haiku-4-5' } } }));
    await expect(convertFileWithClaude({ ...FILE, base64: pdf(150) })).rejects.toThrow(/can read up to 100 at a time/);
    await expect(convertFileWithClaude({ ...FILE, mediaType: 'image/png' as 'application/pdf' })).rejects.toThrow('Only PDF files');
    expect(claude).not.toHaveBeenCalled();
  });
});

describe('PDF checks', () => {
  it('counts pages from the page tree, ignoring bookmark counts', () => {
    expect(countPdfPages(atob(pdf(42)))).toBe(42);
    expect(countPdfPages('%PDF-1.7\n<< /Count 7 /Kids [1 0 R] /Type /Pages >>')).toBe(7);
    expect(countPdfPages('%PDF-1.7\n<< /Type /Page >> << /Type /Page >> << /Type /Outlines /Count 50 >>')).toBe(2);
    expect(countPdfPages('%PDF-1.7\n<< /Type /ObjStm /N 40 >> stream ... endstream')).toBeUndefined();
  });

  it('accepts a readable PDF and returns its page count', () => {
    expect(checkPdf(pdf(5), 1_000_000)).toBe(5);
    expect(checkPdf(pdf(100), 200_000)).toBe(100);
  });
});
