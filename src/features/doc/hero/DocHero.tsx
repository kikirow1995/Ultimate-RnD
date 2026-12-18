import { DocCover } from '@/components/Brand';
import type { Doc } from '@/types';
import { DocMeta } from './DocMeta';
import { DocTags } from './DocTags';
import { DocTitle } from './DocTitle';
import { FolderCrumbs } from './FolderCrumbs';

/** Generative cover art: edge to edge under the status bar on phones, a rounded panel on larger screens. */
export function DocCoverBand({ doc, wide }: { doc: Pick<Doc, 'hue' | 'title' | 'emoji'>; wide: boolean }) {
  return (
    <div className="doc-cover-wrap sm:px-6 sm:pt-[calc(var(--safe-top)+64px)] lg:px-10">
      <DocCover
        hue={doc.hue}
        seed={doc.title}
        emoji={doc.emoji}
        variant="hero"
        className={
          wide
            ? 'doc-cover mx-auto h-[calc(var(--safe-top)+184px)] w-full rounded-b-[28px] sm:h-[232px] sm:max-w-[1180px] sm:rounded-[28px] lg:h-[256px]'
            : 'doc-cover mx-auto h-[calc(var(--safe-top)+184px)] w-full rounded-b-[28px] sm:h-[232px] sm:max-w-[860px] sm:rounded-[28px] lg:h-[256px]'
        }
      />
    </div>
  );
}

/** Folder, title (rename in place), subtitle, meta line and tags. */
export function DocHeading({ doc, onSources }: { doc: Doc; onSources: () => void }) {
  return (
    <header className="urnd-measure pt-7 sm:pt-9">
      <FolderCrumbs folderId={doc.folderId} />
      <div className="mt-3">
        <DocTitle doc={doc} />
      </div>
      {doc.subtitle && <p className="mt-3 font-display text-[18.5px] leading-snug text-pretty text-fg-muted sm:text-[21px]">{doc.subtitle}</p>}
      <div className="mt-5">
        <DocMeta doc={doc} onSources={onSources} />
      </div>
      <div className="mt-4 doc-print-hide">
        <DocTags doc={doc} />
      </div>
    </header>
  );
}
