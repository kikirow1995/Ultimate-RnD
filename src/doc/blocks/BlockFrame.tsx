import { useMemo, useState, type ReactNode } from 'react';
import { Braces, Copy, Ellipsis, FileCode } from 'lucide-react';
import { Button, Menu, Sheet, type MenuItem } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { parseJsonLoose, type BlockLang } from '../spec';
import { InlineMarkdown } from '../InlineMarkdown';
import { BLOCK_NAMES } from './registry';
import { copyWithToast } from '../markdown/dom';

export interface BlockFrameProps {
  lang: BlockLang;
  title?: string;
  subtitle?: string;
  /** "Source: …" footer line; may contain [n] citations. */
  source?: string;
  /** Caveat footer line; may contain [n] citations. */
  note?: string;
  /** Extra toolbar controls (e.g. a chart/table toggle), shown top-right. */
  toolbar?: ReactNode;
  children: ReactNode;
  /** Block body as written: powers "Copy data" and "View source" in the frame menu. */
  raw: string;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
  /** No inner padding (content manages its own). */
  bleed?: boolean;
  className?: string;
  /** Extra overflow-menu items, shown before "Copy data" (e.g. chart downloads). */
  menuItems?: MenuItem[];
  /** Accessible label for the figure when there is no title. */
  ariaLabel?: string;
}

/**
 * The shared card around rich blocks: title, subtitle, toolbar, content, source/note footer
 * and an overflow menu (copy data, view source). Blocks with a title or source use it.
 */
export function BlockFrame({
  lang,
  title,
  subtitle,
  source,
  note,
  toolbar,
  children,
  raw,
  sources,
  onCitationClick,
  bleed,
  className,
  menuItems,
  ariaLabel,
}: BlockFrameProps) {
  const [viewing, setViewing] = useState(false);
  const pretty = useMemo(() => prettyData(lang, raw), [lang, raw]);
  const cite = { sources, onCitationClick };

  const items: MenuItem[] = [
    ...(menuItems?.length ? [...menuItems, { type: 'separator' } as const] : []),
    pretty.json
      ? { label: 'Copy data as JSON', icon: Braces, onSelect: () => void copyWithToast(pretty.text, 'Data copied') }
      : { label: 'Copy source', icon: Copy, onSelect: () => void copyWithToast(pretty.text, 'Source copied') },
    { label: 'View source', icon: FileCode, onSelect: () => setViewing(true) },
  ];

  return (
    <figure className={cn('urnd-frame', bleed && 'is-bleed', className)} data-lang={lang} aria-label={title ? undefined : (ariaLabel ?? BLOCK_NAMES[lang])}>
      <div className="urnd-frame-head">
        <div className="urnd-frame-titles">
          {title ? (
            <figcaption className="urnd-frame-title">
              <InlineMarkdown text={title} inline {...cite} />
            </figcaption>
          ) : (
            <p className="urnd-frame-eyebrow">{BLOCK_NAMES[lang]}</p>
          )}
          {subtitle && (
            <p className="urnd-frame-subtitle">
              <InlineMarkdown text={subtitle} inline {...cite} />
            </p>
          )}
        </div>
        <div className="urnd-frame-tools">
          {toolbar}
          <Menu items={items} align="end" title={title ?? BLOCK_NAMES[lang]}>
            <button type="button" className="urnd-frame-menu" aria-label="More options" title="More options">
              <Ellipsis size={17} aria-hidden />
            </button>
          </Menu>
        </div>
      </div>
      <div className="urnd-frame-body">{children}</div>
      {(source || note) && (
        <div className="urnd-frame-foot">
          {source && (
            <p>
              <span className="urnd-frame-foot-label">Source</span>
              <InlineMarkdown text={source.replace(/^\s*sources?\s*:\s*/i, '')} inline {...cite} />
            </p>
          )}
          {note && (
            <p>
              <span className="urnd-frame-foot-label">Note</span>
              <InlineMarkdown text={note.replace(/^\s*note\s*:\s*/i, '')} inline {...cite} />
            </p>
          )}
        </div>
      )}
      {viewing && (
        <Sheet
          open={viewing}
          onClose={() => setViewing(false)}
          title={title ? `Source of “${title}”` : `${BLOCK_NAMES[lang]} source`}
          description={`The ${lang} block exactly as written in the document.`}
          size="lg"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setViewing(false)}>
                Close
              </Button>
              <Button icon={Copy} onClick={() => void copyWithToast(pretty.text, pretty.json ? 'Data copied' : 'Source copied')}>
                Copy
              </Button>
            </div>
          }
        >
          <pre className="urnd-frame-source" tabIndex={0}>
            <code>{pretty.text}</code>
          </pre>
        </Sheet>
      )}
    </figure>
  );
}

function prettyData(lang: BlockLang, raw: string): { json: boolean; text: string } {
  if (lang === 'mermaid') return { json: false, text: raw.trim() };
  try {
    return { json: true, text: JSON.stringify(parseJsonLoose(raw), null, 2) };
  } catch {
    return { json: false, text: raw.trim() };
  }
}
