import { useRef, useState } from 'react';
import { Folder, FolderPlus, LibraryBig, Sparkles, WandSparkles, type LucideIcon } from 'lucide-react';
import { ROOT_ID, type Destination, type ID } from '@/types';
import { Input } from '@/components/ui';
import { FolderGlyph } from '@/components/Brand';
import { useFolders } from '@/db/hooks';
import { folderPathLabel } from '@/db/repo';
import { cn } from '@/lib/utils';
import { FolderPickerSheet } from './FolderPickerSheet';
import { SectionHeading, optionCard, radioKeyDown } from './parts';

type Mode = Destination['mode'];

const OPTIONS: { mode: Mode; label: string; icon: LucideIcon }[] = [
  { mode: 'auto', label: 'Auto-file', icon: WandSparkles },
  { mode: 'folder', label: 'Choose folder', icon: Folder },
  { mode: 'new-folder', label: 'New folder', icon: FolderPlus },
];
const MODES = OPTIONS.map((o) => o.mode);

/** A button showing a folder (with its path) that opens the picker. */
function FolderButton({ folderId, caption, onClick }: { folderId: ID; caption: string; onClick: () => void }) {
  const folders = useFolders();
  const folder = folders?.find((f) => f.id === folderId);
  const isRoot = folderId === ROOT_ID;
  const missing = !isRoot && folders && !folder;
  const path = folder && folders ? folderPathLabel(folder.parentId, folders) : '';
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-[14px] border border-line bg-surface-2 px-3 py-2.5 text-left transition-colors hover:border-line-strong"
    >
      {folder ? (
        <FolderGlyph color={folder.color} emoji={folder.emoji} size={32} />
      ) : (
        <span className="grid size-8 place-items-center rounded-[10px] bg-surface-3 text-fg-muted">
          <LibraryBig size={16} aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-medium text-fg-subtle">{caption}</span>
        <span className={cn('block truncate text-[14.5px] font-medium', missing ? 'text-danger' : 'text-fg')}>
          {isRoot ? 'Library (top level)' : (folder?.name ?? (missing ? 'Folder not found' : '…'))}
          {folder && folder.parentId !== ROOT_ID && <span className="font-normal text-fg-subtle"> · in {path}</span>}
        </span>
      </span>
      <span className="shrink-0 text-[13px] font-semibold text-accent-ink">Change</span>
    </button>
  );
}

/** Where the finished document goes: auto-filed, an existing folder, or a new one. */
export function DestinationPicker({ value, onChange, error }: { value: Destination; onChange: (d: Destination) => void; error?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<'folder' | 'parent' | null>(null);
  const lastFolder = useRef<ID>(value.mode === 'folder' ? value.folderId : ROOT_ID);
  const lastNew = useRef<{ parentId: ID; name: string }>(value.mode === 'new-folder' ? value : { parentId: ROOT_ID, name: '' });

  const nameRef = useRef<HTMLInputElement>(null);

  const setMode = (mode: Mode) => {
    if (mode === value.mode) return;
    if (value.mode === 'folder') lastFolder.current = value.folderId;
    if (value.mode === 'new-folder') lastNew.current = { parentId: value.parentId, name: value.name };
    if (mode === 'auto') onChange({ mode: 'auto' });
    if (mode === 'folder') onChange({ mode: 'folder', folderId: lastFolder.current });
    if (mode === 'new-folder') onChange({ mode: 'new-folder', ...lastNew.current });
  };

  /** Pointer/Enter selection also moves things along: open the picker or focus the name. */
  const choose = (mode: Mode) => {
    const changed = mode !== value.mode;
    setMode(mode);
    if (mode === 'folder' && changed && lastFolder.current === ROOT_ID) setPicker('folder');
    if (mode === 'new-folder') requestAnimationFrame(() => nameRef.current?.focus());
  };

  return (
    <section id="destination" className="animate-fade-up scroll-mt-24" style={{ animationDelay: '180ms' }}>
      <SectionHeading id="destination-heading" title="Where should it go?" />
      <div ref={ref} role="radiogroup" aria-labelledby="destination-heading" onKeyDown={radioKeyDown(MODES, value.mode, setMode, ref)} className="grid grid-cols-3 gap-2">
        {OPTIONS.map(({ mode, label, icon: Icon }) => {
          const selected = value.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(mode)}
              className={cn(optionCard(selected), 'flex flex-col items-center gap-2 px-2 py-3.5 text-center')}
            >
              <Icon size={20} strokeWidth={1.9} className={selected ? 'text-accent-ink' : 'text-fg-subtle'} aria-hidden />
              <span className="text-[13px] leading-tight font-semibold text-fg">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3">
        {value.mode === 'auto' && (
          <p className="flex items-start gap-2 px-1 text-[13px] leading-snug text-fg-subtle">
            <Sparkles size={15} className="mt-px shrink-0 text-accent-ink" aria-hidden />
            The AI files it in the best folder, and creates one if nothing fits.
          </p>
        )}
        {value.mode === 'folder' && <FolderButton folderId={value.folderId} caption="Save in" onClick={() => setPicker('folder')} />}
        {value.mode === 'new-folder' && (
          <div className="flex flex-col gap-2">
            <Input
              ref={nameRef}
              icon={FolderPlus}
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="Name the new folder"
              aria-label="New folder name"
              maxLength={80}
            />
            <FolderButton folderId={value.parentId} caption="Create it inside" onClick={() => setPicker('parent')} />
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 pl-1 text-[13px] font-medium text-danger">
            {error}
          </p>
        )}
      </div>

      <FolderPickerSheet
        open={picker !== null}
        onClose={() => setPicker(null)}
        title={picker === 'parent' ? 'Create the folder inside…' : 'Save the document in…'}
        value={picker === 'parent' && value.mode === 'new-folder' ? value.parentId : value.mode === 'folder' ? value.folderId : ROOT_ID}
        onPick={(id) => {
          if (picker === 'parent' && value.mode === 'new-folder') onChange({ ...value, parentId: id });
          else onChange({ mode: 'folder', folderId: id });
        }}
      />
    </section>
  );
}
