/**
 * The document page (/#/doc/:docId): a reader with a table of contents, sources, private
 * notes, a chat with the document, AI and manual editing, versions, export and sharing.
 */
import { useDoc } from '@/db/hooks';
import { DocScreen } from './DocScreen';
import { DocMissing, DocSkeleton, DocTrashed } from './DocStates';
import './doc.css';

export function DocPage({ docId }: { docId: string }) {
  const doc = useDoc(docId);
  if (doc === undefined) return <DocSkeleton />;
  if (doc === null) return <DocMissing docId={docId} />;
  if (doc.deletedAt) return <DocTrashed doc={doc} />;
  return <DocScreen doc={doc} />;
}
