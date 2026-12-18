// STUB — to be replaced by the PWA/data agent (G). Keep the export names and signatures.
import type { Doc, ID } from '@/types';

/** accept= attribute for file inputs. */
export const IMPORT_ACCEPT = '.md,.markdown,.txt,.html,.htm,.json,.pdf,.docx,text/markdown,text/plain,text/html,application/json,application/pdf';

export interface ImportResult {
  created: Doc[];
  skipped: { name: string; reason: string }[];
}

/**
 * Turn files into documents in `folderId`. Markdown/text/HTML/Word are converted locally;
 * PDFs are converted by Claude when `useAI` (otherwise skipped with a reason). JSON files
 * exported by this app (single doc or backup) are restored as documents.
 */
export async function importFiles(
  files: File[],
  opts: { folderId: ID; useAI?: boolean; onProgress?: (done: number, total: number, name: string) => void; signal?: AbortSignal },
): Promise<ImportResult> {
  void files;
  void opts;
  return { created: [], skipped: [] };
}
