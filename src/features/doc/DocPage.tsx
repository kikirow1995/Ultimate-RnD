// STUB — to be replaced by the document-page agent (F). Keep the export name and props.
import { useDoc } from '@/db/hooks';
import { DocRenderer } from '@/doc/DocRenderer';
import { Page, PageHeader } from '@/components/ui';

export function DocPage({ docId }: { docId: string }) {
  const doc = useDoc(docId);
  if (!doc) return null;
  return (
    <Page width="reading">
      <PageHeader title={doc.title} back="/library" />
      <DocRenderer content={doc.content} sources={doc.sources} />
    </Page>
  );
}
