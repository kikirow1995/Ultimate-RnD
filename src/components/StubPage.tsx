// Placeholder used by stub pages until each feature agent replaces them.
import { Construction } from 'lucide-react';
import { EmptyState, Page, PageHeader } from '@/components/ui';

export function StubPage({ title, note }: { title: string; note?: string }) {
  return (
    <Page>
      <PageHeader title={title} />
      <EmptyState icon={Construction} title="Coming together" description={note ?? 'This screen is being built.'} />
    </Page>
  );
}
