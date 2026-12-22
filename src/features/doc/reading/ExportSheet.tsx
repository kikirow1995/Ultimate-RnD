import type { LucideIcon } from 'lucide-react';
import { Braces, ClipboardCopy, FileCode2, FileText, Printer } from 'lucide-react';
import { Sheet } from '@/components/ui';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { copyAsMarkdown, downloadDoc, printDoc } from '../lib/exporting';
import { HOSTED } from '@/lib/hosted';

interface Option {
  icon: LucideIcon;
  label: string;
  detail: string;
  run: (doc: Doc) => void;
}

const OPTIONS: Option[] = [
  { icon: FileText, label: 'Markdown', detail: 'Plain text with formatting. Opens in any notes app.', run: (d) => void downloadDoc(d, 'md') },
  { icon: FileCode2, label: 'Web page', detail: 'One file with the charts, to open in any browser.', run: (d) => void downloadDoc(d, 'html') },
  { icon: Printer, label: 'Print or save as PDF', detail: 'A clean printout with the sources.', run: () => void printDoc() },
  { icon: ClipboardCopy, label: 'Copy as Markdown', detail: 'Paste it into another app.', run: (d) => void copyAsMarkdown(d) },
  { icon: Braces, label: 'JSON', detail: 'Everything, for backups or other tools.', run: (d) => void downloadDoc(d, 'json') },
];

/** Phones: export formats with a word on what each is for (desktop lists them in the More menu). */
export function ExportSheet({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  return (
    <Sheet open={ui.sheet === 'export'} onClose={ui.closeSheet} title="Export" size="sm" bodyClassName="px-3 sm:px-4">
      <ul className="flex flex-col pb-2">
        {OPTIONS.filter((o) => !HOSTED || o.icon !== Printer).map((o) => (
          <li key={o.label}>
            <button
              type="button"
              onClick={() => {
                ui.closeSheet();
                o.run(doc);
              }}
              className="flex w-full items-center gap-3.5 rounded-[14px] px-2.5 py-3 text-left transition-colors hover:bg-surface-2"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-[12px] border border-line bg-surface-2 text-fg-muted">
                <o.icon size={19} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15.5px] font-medium text-fg">{o.label}</span>
                <span className="block text-[13px] leading-snug text-fg-subtle">{o.detail}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
