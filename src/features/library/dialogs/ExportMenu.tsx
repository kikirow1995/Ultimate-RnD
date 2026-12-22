import { useLiveQuery } from 'dexie-react-hooks';
import { Braces, FileText, Globe } from 'lucide-react';
import { MenuPopover, type MenuItem } from '@/components/ui';
import { db } from '@/db/db';
import { truncate } from '@/lib/utils';
import { exportDocAs, type ExportFormat } from '../ops';
import { closeSheet, useSheets } from '../sheets';
import { useSticky } from './useSticky';

const close = () => closeSheet('exporter');

/** Small format chooser for "Export…" (a popover on desktop, an action sheet on phones). */
export function ExportMenu() {
  const req = useSheets((s) => s.exporter);
  const shown = useSticky(req);
  const docId = shown?.docId;
  const title = useLiveQuery(async () => (docId ? ((await db.docList.get(docId))?.title ?? null) : null), [docId]);
  if (!shown) return null;
  const run = (format: ExportFormat) => void exportDocAs(shown.docId, format);
  const items: MenuItem[] = [
    { type: 'label', label: 'Export as' },
    { label: 'Markdown', icon: FileText, hint: '.md', onSelect: () => run('md') },
    { label: 'Web page with charts', icon: Globe, hint: '.html', onSelect: () => run('html') },
    { label: 'JSON backup', icon: Braces, hint: '.json', onSelect: () => run('json') },
  ];
  return <MenuPopover open={!!req} anchor={shown.anchor} items={items} onClose={close} title={title ? `Export “${truncate(title, 36)}”` : 'Export'} />;
}
