/**
 * Settings → Data: storage use and protection, backup and restore, imports and the danger zone.
 * Rendered by the settings page (E2) inside its Data section.
 */
import { SyncCard } from '@/hosted/SyncCard';
import { HOSTED } from '@/lib/hosted';
import { BackupGroup } from './BackupGroup';
import { EraseGroup } from './EraseGroup';
import { ImportGroup } from './ImportGroup';
import { StorageCard } from './StorageCard';

/** The "Erase everything" danger zone on its own, for hosts that want it last on the page. */
export { EraseGroup as DataDangerZone } from './EraseGroup';

export function DataSection({ dangerZone = true }: { /** Render the "Erase everything" group (default true). */ dangerZone?: boolean } = {}) {
  return (
    <div className="flex flex-col gap-7">
      {HOSTED ? <SyncCard /> : <StorageCard />}
      <BackupGroup />
      <ImportGroup />
      {dangerZone && <EraseGroup />}
    </div>
  );
}
