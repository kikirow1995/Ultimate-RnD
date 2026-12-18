/** Renders the library dialogs opened through src/features/library/sheets.ts. Mounted once in App. */
import { lazy, Suspense, useState } from 'react';
import { ExportMenu } from './dialogs/ExportMenu';
import { FolderEditor } from './dialogs/FolderEditor';
import { MoveSheet } from './dialogs/MoveSheet';
import { useSheets } from './sheets';

// The organiser and importer pull in more code (AI client, file converters): load on first use.
const Organizer = lazy(() => import('./dialogs/Organizer').then((m) => ({ default: m.Organizer })));
const Importer = lazy(() => import('./dialogs/Importer').then((m) => ({ default: m.Importer })));

export function LibraryHost() {
  const wantsOrganizer = useSheets((s) => !!s.organizer);
  const wantsImporter = useSheets((s) => !!s.importer);
  // Once loaded, keep them mounted so closing animations play.
  const [organizerLoaded, setOrganizerLoaded] = useState(false);
  const [importerLoaded, setImporterLoaded] = useState(false);
  if (wantsOrganizer && !organizerLoaded) setOrganizerLoaded(true);
  if (wantsImporter && !importerLoaded) setImporterLoaded(true);

  return (
    <>
      <MoveSheet />
      <FolderEditor />
      <ExportMenu />
      {organizerLoaded && (
        <Suspense fallback={null}>
          <Organizer />
        </Suspense>
      )}
      {importerLoaded && (
        <Suspense fallback={null}>
          <Importer />
        </Suspense>
      )}
    </>
  );
}
