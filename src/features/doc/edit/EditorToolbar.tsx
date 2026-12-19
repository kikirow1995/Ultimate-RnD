import type { LucideIcon } from 'lucide-react';
import {
  Bold,
  Calculator,
  CalendarRange,
  ChartLine,
  ChartPie,
  CircleHelp,
  Gauge,
  Heading2,
  Heading3,
  Italic,
  Layers,
  Lightbulb,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Plus,
  Quote,
  Rows3,
  Scale,
  Table2,
  Trophy,
  Workflow,
} from 'lucide-react';
import { Menu, type MenuItem } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { insertTemplates, type InsertKind, type InsertTemplate } from '../logic/blockTemplates';
import { insertBlock, insertLink, toggleHeading, toggleList, toggleQuote, toggleWrap, type TextState } from '../logic/markdownEdits';

export type EditAction = (state: TextState) => TextState;

const KIND_ICONS: Record<InsertKind, LucideIcon> = {
  callout: Lightbulb,
  table: Rows3,
  chart: ChartLine,
  stats: Gauge,
  timeline: CalendarRange,
  mermaid: Workflow,
  scorecard: Trophy,
  proscons: Scale,
  faq: CircleHelp,
  calculator: Calculator,
  flashcards: Layers,
  quiz: ListChecks,
  datatable: Table2,
};

const iconFor = (t: InsertTemplate): LucideIcon => (t.kind === 'chart' && /donut|pie/i.test(t.label) ? ChartPie : KIND_ICONS[t.kind]);

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

export const bold: EditAction = (s) => toggleWrap(s, '**', 'bold text');
export const italic: EditAction = (s) => toggleWrap(s, '_', 'italic text');
export const link: EditAction = (s) => insertLink(s);

const TOOLS: ({ icon: LucideIcon; label: string; action: EditAction } | 'gap')[] = [
  { icon: Heading2, label: 'Heading', action: (s) => toggleHeading(s, 2) },
  { icon: Heading3, label: 'Subheading', action: (s) => toggleHeading(s, 3) },
  'gap',
  { icon: Bold, label: `Bold (${mod}B)`, action: bold },
  { icon: Italic, label: `Italic (${mod}I)`, action: italic },
  'gap',
  { icon: List, label: 'Bulleted list', action: (s) => toggleList(s, false) },
  { icon: ListOrdered, label: 'Numbered list', action: (s) => toggleList(s, true) },
  { icon: Quote, label: 'Quote', action: toggleQuote },
  { icon: Link2, label: `Link (${mod}K)`, action: link },
];

function ToolButton({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      // Keep the selection in the textarea.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="grid size-9 shrink-0 place-items-center rounded-[10px] text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg active:scale-95"
    >
      <Icon size={18} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** Formatting buttons and the Insert menu (every interactive block, with a valid example). */
export function EditorToolbar({ onAction, className }: { onAction: (action: EditAction) => void; className?: string }) {
  // On phones the menu is a sheet titled "Insert" (the Menu's breakpoint), so no label as well.
  const popover = useMediaQuery('(min-width: 640px)');
  const inserts: MenuItem[] = [
    ...(popover ? [{ type: 'label', label: 'Insert' } as const] : []),
    ...insertTemplates().map<MenuItem>((t) => ({ label: t.label, icon: iconFor(t), onSelect: () => onAction((s) => insertBlock(s, t.markdown)) })),
  ];

  return (
    <div role="toolbar" aria-label="Formatting" className={cn('flex items-center gap-1', className)}>
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto scrollbar-none [mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)] sm:[mask-image:none]">
        {TOOLS.map((t, i) =>
          t === 'gap' ? <span key={i} className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden /> : <ToolButton key={i} icon={t.icon} label={t.label} onClick={() => onAction(t.action)} />,
        )}
      </div>
      <span className="h-5 w-px shrink-0 bg-line" aria-hidden />
      <Menu items={inserts} align="end" title="Insert">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-[13.5px] font-medium text-accent-ink transition-colors hover:bg-accent-soft"
        >
          <Plus size={17} strokeWidth={2.2} aria-hidden />
          Insert
        </button>
      </Menu>
    </div>
  );
}
