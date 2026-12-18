// STUB — to be replaced by the library agent (C). Keep the export name and props.
import { StubPage } from '@/components/StubPage';

/** The library: folders and documents in one folder (ROOT when folderId is absent). */
export function LibraryPage({ folderId }: { folderId?: string }) {
  return <StubPage title="Library" note={folderId} />;
}
