// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
/**
 * Turn a file the app cannot read natively (PDF) into a Research Markdown document by
 * sending it to Claude as a document content block.
 */
export async function convertFileWithClaude(
  file: { name: string; mediaType: 'application/pdf'; base64: string },
  opts?: { signal?: AbortSignal; onText?: (delta: string) => void },
): Promise<{ title: string; subtitle?: string; emoji?: string; summary?: string; tags: string[]; content: string }> {
  void file;
  void opts;
  throw new Error('not implemented');
}
