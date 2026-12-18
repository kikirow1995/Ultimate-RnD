import { useContext } from 'react';
import { CornerLeftUp } from 'lucide-react';
import { InlineMarkdown } from '../InlineMarkdown';
import { DocContext } from './context';
import { scrollToId } from './dom';
import type { FootnoteDef } from './analyze';

/** One numbered list of footnotes for the whole document (remark-gfm's per-chunk lists are dropped). */
export function Footnotes({ items }: { items: FootnoteDef[] }) {
  const { idPrefix } = useContext(DocContext);
  if (!items.length) return null;
  return (
    <section className="md-footnotes" aria-label="Footnotes">
      <p className="md-footnotes-title" aria-hidden>
        Notes
      </p>
      <ol>
        {items.map((f) => (
          <li key={f.id} id={`${idPrefix}-fn-${f.n}`}>
            <InlineMarkdown text={f.text} inline />
            <a
              href={`#${idPrefix}-fnref-${f.n}`}
              className="md-fn-back"
              aria-label={`Back to reference ${f.n}`}
              onClick={(e) => {
                e.preventDefault();
                scrollToId(`${idPrefix}-fnref-${f.n}`);
              }}
            >
              <CornerLeftUp aria-hidden />
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
