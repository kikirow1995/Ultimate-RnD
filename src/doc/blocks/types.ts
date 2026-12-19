import type { BlockLang, BlockSpecs } from '../spec';
import type { Source } from '@/types';
import type { CitationClick } from '../markdown/context';

/**
 * Props every rich-block component receives. `spec` is already parsed and validated with
 * parseBlock (src/doc/spec.ts); components never see invalid data.
 */
export interface BlockProps<K extends BlockLang = BlockLang> {
  spec: BlockSpecs[K];
  /** The block body exactly as written (for "copy data" / "view source"). */
  raw: string;
  /** Document sources, so citations inside block strings can be resolved. */
  sources?: Source[];
  onCitationClick?: CitationClick;
  /** True while the document is still being generated (skip expensive animations). */
  streaming?: boolean;
  /** Compact rendering for narrow containers such as chat bubbles. */
  compact?: boolean;
}
