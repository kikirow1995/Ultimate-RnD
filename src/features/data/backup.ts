// STUB — to be replaced by the PWA/data agent (G). Keep the export names and signatures.
/** Whole-library backup and restore. The API key is never included. */

export interface BackupSummary {
  folders: number;
  docs: number;
  versions: number;
  chats: number;
  jobs: number;
}

/** A .zip (fflate) with library.json plus every document as Markdown in its folder path. */
export async function exportBackup(): Promise<Blob> {
  throw new Error('not implemented');
}

/** Restore from a backup .zip or .json. merge: add/replace by id; replace: wipe first. */
export async function importBackup(file: File, mode: 'merge' | 'replace'): Promise<BackupSummary> {
  void file;
  void mode;
  throw new Error('not implemented');
}

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  return null;
}
