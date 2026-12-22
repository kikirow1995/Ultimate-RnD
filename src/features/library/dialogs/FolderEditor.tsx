import { useMemo, useState } from 'react';
import { motion, useReducedMotionConfig } from 'motion/react';
import { Ban, Check } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { FOLDER_COLORS, FolderGlyph, folderColorVar } from '@/components/Brand';
import { Button, Field, Input, Sheet, Textarea } from '@/components/ui';
import { createFolder, updateFolder } from '@/db/repo';
import { toast } from '@/stores/ui';
import { radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { cn, truncate } from '@/lib/utils';
import { ROOT_ID, type Folder, type FolderColor } from '@/types';
import { useFolderIndex } from '../hooks/useLibraryData';
import { FOLDER_EMOJI, firstGrapheme } from '../logic/emoji';
import { pickFolderColor, suggestEmoji } from '../logic/look';
import { pathLabel, type LibraryIndex } from '../logic/tree';
import { useSheets, type FolderEditorRequest } from '../sheets';
import { useSticky } from './useSticky';

const cancel = () => useSheets.getState().folderEditor?.resolve(null);
const FORM_ID = 'folder-editor-form';
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Create or edit a folder: name, emoji, colour and an optional description. */
export function FolderEditor() {
  const req = useSheets((s) => s.folderEditor);
  const nonce = useSheets((s) => s.nonce);
  const shown = useSticky(req);
  const index = useFolderIndex();
  if (!shown || !index) return null;
  const folder = shown.folderId ? index.byId.get(shown.folderId) : undefined;
  if (shown.folderId && !folder) return null;
  return <EditorDialog key={nonce} open={!!req} req={shown} folder={folder} index={index} />;
}

function EditorDialog({ open, req, folder, index }: { open: boolean; req: FolderEditorRequest; folder?: Folder; index: LibraryIndex }) {
  const reduce = useReducedMotionConfig();
  const parentId = folder ? folder.parentId : req.parentId;
  const siblings = useMemo(() => index.children.get(parentId) ?? [], [index, parentId]);
  const [name, setName] = useState(folder?.name ?? '');
  const [emoji, setEmoji] = useState(folder?.emoji ?? '');
  // New folders get an emoji guessed from the name until the user picks one.
  const [emojiChosen, setEmojiChosen] = useState(!!folder);
  const [typed, setTyped] = useState('');
  const [color, setColor] = useState<FolderColor>(() => folder?.color ?? pickFolderColor(siblings.map((f) => f.color), FOLDER_COLORS));
  const [description, setDescription] = useState(folder?.description ?? '');
  const [busy, setBusy] = useState(false);

  const glyph = emojiChosen ? emoji : suggestEmoji(name);
  const trimmed = name.trim();
  const duplicate = !!trimmed && siblings.some((f) => f.id !== folder?.id && f.name.trim().toLowerCase() === trimmed.toLowerCase());
  const where = parentId === ROOT_ID || !index.byId.has(parentId) ? 'In Library (top level)' : `Inside ${pathLabel(parentId, index.byId)}`;
  const tint = folderColorVar(color);

  const chooseEmoji = (value: string) => {
    setEmojiChosen(true);
    setEmoji(value);
  };

  const submit = async () => {
    if (!trimmed || busy) return;
    setBusy(true);
    const look = { emoji: glyph || undefined, color, description: description.trim() || undefined };
    try {
      if (folder) {
        await updateFolder(folder.id, { name: trimmed, ...look });
        req.resolve(folder.id);
      } else {
        const created = await createFolder({ name: trimmed, parentId, ...look });
        req.resolve(created.id);
        toast({
          title: `Created “${truncate(trimmed, 40)}”`,
          tone: 'success',
          action: { label: 'Open', onClick: () => go(paths.library(created.id)) },
        });
      }
    } catch (err) {
      setBusy(false);
      toast({ title: folder ? 'Couldn’t save the folder' : 'Couldn’t create the folder', description: (err as Error).message, tone: 'danger' });
    }
  };

  return (
    <Sheet
      open={open}
      onClose={cancel}
      title={folder ? 'Edit folder' : 'New folder'}
      description={where}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={cancel}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={FORM_ID} disabled={!trimmed} loading={busy}>
            {folder ? 'Save changes' : 'Create folder'}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {/* Live preview */}
        <div
          className="flex items-center gap-4 rounded-[22px] border border-line p-4 transition-[background-image] duration-300"
          style={{ backgroundImage: `linear-gradient(135deg, color-mix(in oklab, ${tint} 24%, transparent) 0%, color-mix(in oklab, ${tint} 6%, transparent) 70%)` }}
        >
          <motion.div
            key={`${color}${glyph}`}
            initial={reduce ? false : { scale: 0.82, rotate: -6 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
          >
            <FolderGlyph color={color} emoji={glyph || undefined} size={68} className="drop-shadow-[0_10px_18px_rgba(0,0,0,0.25)]" />
          </motion.div>
          <div className="min-w-0 flex-1">
            <p className={cn('truncate font-display text-[22px] leading-tight', trimmed ? 'text-fg' : 'text-fg-faint')}>{trimmed || 'Folder name'}</p>
            <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-fg-muted">{description.trim() || (folder ? where : 'Empty folder')}</p>
          </div>
        </div>

        <Field
          label="Name"
          htmlFor="folder-name"
          hint={duplicate ? <span className="text-warning">There’s already a folder called “{truncate(trimmed, 40)}” here.</span> : undefined}
        >
          <Input
            id="folder-name"
            data-autofocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="For example: Market research"
            maxLength={80}
            autoComplete="off"
            enterKeyHint="done"
          />
        </Field>

        <Field label="Colour">
          <div
            role="radiogroup"
            aria-label="Folder colour"
            onKeyDown={radioGroupKeys(FOLDER_COLORS, color, setColor)}
            className="grid grid-cols-[repeat(6,32px)] justify-between gap-y-2.5 sm:flex sm:flex-wrap sm:gap-2.5"
          >
            {FOLDER_COLORS.map((c) => {
              const on = c === color;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={radioTabIndex(FOLDER_COLORS, color, c)}
                  aria-label={capitalise(c)}
                  title={capitalise(c)}
                  onClick={() => setColor(c)}
                  className="grid size-8 place-items-center rounded-full text-white forced-color-adjust-none transition-transform duration-150 hover:scale-110 active:scale-95"
                  style={{
                    background: folderColorVar(c),
                    boxShadow: on ? `0 0 0 2px var(--surface), 0 0 0 4px ${folderColorVar(c)}` : 'inset 0 0 0 1px rgba(255,255,255,0.12)',
                  }}
                >
                  {on && <Check size={16} strokeWidth={3} aria-hidden className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]" />}
                </button>
              );
            })}
          </div>
        </Field>

        <Field
          label="Emoji"
          action={
            <Input
              aria-label="Type any emoji"
              placeholder="Type any emoji"
              value={typed}
              onChange={(e) => {
                const g = firstGrapheme(e.target.value);
                setTyped(g);
                if (g) chooseEmoji(g);
              }}
              className="h-9! w-[150px]! rounded-[11px]! text-center text-[14px]"
              autoComplete="off"
              enterKeyHint="done"
            />
          }
        >
          <div
            data-no-drag
            role="listbox"
            aria-label="Choose an emoji"
            className="grid max-h-[176px] grid-cols-[repeat(auto-fill,minmax(42px,1fr))] gap-1 overflow-y-auto overscroll-contain rounded-[16px] border border-line bg-surface-2/60 p-1.5"
          >
            <button
              type="button"
              role="option"
              aria-selected={!glyph}
              aria-label="No emoji"
              title="No emoji"
              onClick={() => chooseEmoji('')}
              className={cn(
                'grid h-10 place-items-center rounded-xl text-fg-subtle transition-colors hover:bg-surface-3',
                !glyph && 'bg-accent-soft text-accent-ink ring-1 ring-accent/60',
              )}
            >
              <Ban size={18} aria-hidden />
            </button>
            {FOLDER_EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                role="option"
                aria-selected={glyph === e}
                aria-label={e}
                onClick={() => chooseEmoji(e)}
                className={cn(
                  'grid h-10 place-items-center rounded-xl text-[22px] leading-none transition-[background-color,transform] duration-150 hover:scale-110 hover:bg-surface-3',
                  glyph === e && 'bg-accent-soft ring-1 ring-accent/60',
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Description" htmlFor="folder-description" hint="Optional. Helps Claude decide what belongs here when it organises.">
          <Textarea
            id="folder-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What goes in this folder?"
            rows={2}
            maxLength={280}
          />
        </Field>
      </form>
    </Sheet>
  );
}
