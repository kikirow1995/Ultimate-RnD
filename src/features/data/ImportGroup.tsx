/** Bring existing files into the library, and let Claude tidy loose documents into folders. */
import { FileUp, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui';
import { toast } from '@/stores/ui';
import { ROOT_ID } from '@/types';
import { useLibraryCounts } from './StorageCard';
import { Group, Row } from './ui';
import { HOSTED } from '@/lib/hosted';

const FORMATS = ['Markdown', 'Text', 'HTML', 'Word', ...(HOSTED ? [] : ['PDF']), 'Zip'];

async function openLibrarySheet(which: 'importer' | 'organizer') {
  try {
    const sheets = await import('@/features/library/sheets');
    if (which === 'importer') sheets.openImporter({ folderId: ROOT_ID });
    else sheets.openOrganizer({ folderId: ROOT_ID });
  } catch {
    toast({ tone: 'danger', title: 'Couldn’t open that just now', description: 'Check your connection and try again.' });
  }
}

export function ImportGroup() {
  const counts = useLibraryCounts();
  return (
    <Group title="Import" footer={HOSTED ? 'Files are converted on this device. PDFs can’t be imported in this version of the app: save them as Word or text first.' : 'PDFs are converted by Claude, which uses your API credit. Everything else is converted on this device.'}>
      <Row
        icon={FileUp}
        label="Import files"
        description="Turn notes, web pages and documents you already have into documents in your library."
        footer={
          <ul className="flex flex-wrap gap-1.5" aria-label="Formats you can import">
            {FORMATS.map((f) => (
              <li key={f} className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11.5px] font-medium text-fg-muted">
                {f}
              </li>
            ))}
          </ul>
        }
      >
        <Button size="sm" variant="secondary" icon={FileUp} onClick={() => void openLibrarySheet('importer')}>
          Import…
        </Button>
      </Row>
      <Row
        icon={Sparkles}
        label="Organise my library"
        description="Claude sorts loose documents into a tidy set of folders. You review every change before anything moves."
      >
        <Button size="sm" variant="secondary" icon={Sparkles} disabled={!counts?.docs} onClick={() => void openLibrarySheet('organizer')}>
          Organise…
        </Button>
      </Row>
    </Group>
  );
}
