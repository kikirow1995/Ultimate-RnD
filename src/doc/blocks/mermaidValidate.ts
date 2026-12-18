import { scanFencedBlocks, type BlockIssue } from '../spec';
import { loadMermaid } from './parts/mermaidRender';

/**
 * Check every ```mermaid block with mermaid.parse (lazy-loads Mermaid). Each problem comes
 * back as a BlockIssue whose `error` is Mermaid's full message (line, column and an excerpt),
 * which is what a repair prompt needs.
 */
export async function validateMermaidBlocks(markdown: string): Promise<BlockIssue[]> {
  const blocks = scanFencedBlocks(markdown)
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.lang === 'mermaid');
  if (!blocks.length) return [];

  const mermaid = await loadMermaid();
  const issues: BlockIssue[] = [];
  for (const { block, index } of blocks) {
    const issue = (error: string): BlockIssue => ({ index, lang: 'mermaid', raw: block.body, error, start: block.start, end: block.end });
    if (block.unterminated) {
      issues.push(issue('block is missing its closing fence'));
      continue;
    }
    if (!block.body.trim()) {
      issues.push(issue('the diagram is empty'));
      continue;
    }
    try {
      await mermaid.parse(block.body);
    } catch (e) {
      issues.push(issue(e instanceof Error ? e.message : String(e)));
    }
  }
  return issues;
}
