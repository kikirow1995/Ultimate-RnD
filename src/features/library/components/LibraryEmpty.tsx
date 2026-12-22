import { useState } from 'react';
import { BookOpen, FlaskConical, FolderPlus, FolderTree, NotebookPen, Sparkles, Upload, Lock, WifiOff, type LucideIcon } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { FolderGlyph, folderColorVar } from '@/components/Brand';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Folder, ID } from '@/types';
import { addSample, newResearchIn } from '../ops';
import { createNote, openFolderEditor, openImporter } from '../sheets';
import { HOSTED } from '@/lib/hosted';

function Feature({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="flex gap-3 text-left">
      <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-muted">
        <Icon size={17} aria-hidden />
      </div>
      <div>
        <p className="text-[13.5px] font-semibold text-fg">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{text}</p>
      </div>
    </div>
  );
}

/** The very first visit: nothing in the library yet. */
export function EmptyLibrary() {
  const [adding, setAdding] = useState(false);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-2 pt-6 pb-10 text-center animate-fade-up sm:pt-12">
      <div className="relative mb-8 h-[128px] w-[232px]" aria-hidden>
        <div className="absolute inset-x-6 inset-y-4 rounded-full bg-accent-gradient opacity-25 blur-3xl" />
        {/* Wrappers do the positioning: FolderGlyph is position: relative itself. */}
        <span className="absolute top-9 left-0 -rotate-[14deg]">
          <FolderGlyph color="violet" emoji="🧠" size={72} className="animate-float [animation-delay:-1.5s]" />
        </span>
        <span className="absolute top-0 left-[68px]">
          <FolderGlyph color="amber" emoji="📈" size={96} className="animate-float" />
        </span>
        <span className="absolute top-9 right-0 rotate-[14deg]">
          <FolderGlyph color="teal" emoji="🔬" size={72} className="animate-float [animation-delay:-3s]" />
        </span>
      </div>
      <h2 className="font-display text-[30px] leading-tight font-medium tracking-[-0.02em] text-balance text-fg sm:text-[34px]">
        Your research, beautifully filed
      </h2>
      <p className="mt-3 max-w-md text-[15px] leading-relaxed text-pretty text-fg-muted">
        Every report Claude writes for you lands here, in folders you can nest as deep as you like. Bring your own notes and files
        too.
      </p>
      <div className="mt-7 flex w-full flex-col items-stretch gap-2.5 sm:w-auto sm:flex-row sm:items-center">
        <Button variant="primary" size="lg" icon={FlaskConical} onClick={() => go(paths.newResearch)}>
          Start your first research
        </Button>
        <Button variant="secondary" size="lg" icon={Upload} onClick={() => openImporter({})}>
          Import files
        </Button>
      </div>
      <Button
        variant="ghost"
        size="sm"
        icon={BookOpen}
        loading={adding}
        className="mt-3"
        onClick={() => {
          setAdding(true);
          void addSample().finally(() => setAdding(false));
        }}
      >
        Add the sample document
      </Button>
      <div className="mt-12 grid w-full gap-5 border-t border-line pt-8 sm:grid-cols-3 sm:gap-6">
        <Feature icon={FolderTree} title="Folders in folders" text="Nest without limits. Drag things where they belong." />
        <Feature icon={Sparkles} title="Tidy with AI" text="Claude can sort a messy pile into neat folders." />
        {HOSTED ? (
          <Feature icon={Lock} title="Yours alone" text="Kept privately in your Claude account, on all your devices." />
        ) : (
          <Feature icon={WifiOff} title="Yours, offline" text="Everything stays on this device and opens offline." />
        )}
      </div>
    </div>
  );
}

/** A folder with nothing in it: offer the useful next steps. */
export function EmptyFolder({ folder, folderId, canDrop }: { folder: Folder; folderId: ID; canDrop: boolean }) {
  return (
    <div className="flex flex-col items-center rounded-[24px] border border-dashed border-line-strong px-6 py-12 text-center animate-fade-up sm:py-16">
      <div className="relative mb-5">
        <div className="absolute inset-0 scale-150 rounded-full opacity-30 blur-2xl" style={{ background: folderColorVar(folder.color) }} aria-hidden />
        <FolderGlyph color={folder.color} emoji={folder.emoji} size={76} className="relative" />
      </div>
      <h3 className="text-[18px] font-semibold tracking-tight text-fg">Nothing in {folder.name} yet</h3>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-fg-muted">
        Start research that files itself here, jot down a note or bring in files.
        {canDrop && ' You can also drag documents or files onto this page.'}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button variant="primary" icon={FlaskConical} onClick={() => newResearchIn(folderId)}>
          New research here
        </Button>
        <Button variant="secondary" icon={NotebookPen} onClick={() => void createNote(folderId)}>
          New note
        </Button>
        <Button variant="secondary" icon={Upload} onClick={() => openImporter({ folderId })}>
          Import files
        </Button>
        <Button variant="ghost" icon={FolderPlus} onClick={() => void openFolderEditor({ parentId: folderId })}>
          New subfolder
        </Button>
      </div>
    </div>
  );
}

/** No documents match a quick filter. */
export function EmptyFilter({ icon: Icon, title, text, className }: { icon: LucideIcon; title: string; text: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center animate-fade-up', className)}>
      <div className="mb-4 grid size-14 place-items-center rounded-[20px] border border-line bg-surface text-fg-subtle shadow-card">
        <Icon size={24} strokeWidth={1.8} aria-hidden />
      </div>
      <h3 className="text-[16px] font-semibold text-fg">{title}</h3>
      <p className="mt-1 max-w-xs text-[14px] leading-relaxed text-fg-muted">{text}</p>
    </div>
  );
}
