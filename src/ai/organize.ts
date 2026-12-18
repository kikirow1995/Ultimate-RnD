// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
import type { ID, OrganizePlan } from '@/types';

export interface OrganizeScope {
  /** Folder to organise (ROOT_ID = the whole library). */
  folderId: ID;
  /** Include everything below the folder (default true). */
  deep?: boolean;
  /** Optional user guidance, e.g. "group by client", "max 2 levels". */
  instructions?: string;
}

/**
 * Ask Claude (utility model, structured output) for a tidy folder structure for the docs
 * and folders in scope. Missing summaries/tags are generated first (enrichDocs) so the
 * model knows what each document is about. The plan is normalised and validated against
 * the current library before it is returned.
 */
export async function proposeOrganization(
  scope: OrganizeScope,
  opts?: { signal?: AbortSignal; onProgress?: (message: string) => void },
): Promise<{ plan: OrganizePlan; warnings: string[] }> {
  void scope;
  void opts;
  throw new Error('not implemented');
}
