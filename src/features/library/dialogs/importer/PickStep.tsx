/** Importer step one: choose files, where they go, and what Claude should do with them. */
import { useRef } from 'react';
import { CloudUpload, Plus } from 'lucide-react';
import { Button, Field, Select, Switch } from '@/components/ui';
import { IMPORT_ACCEPT } from '@/features/data/importFiles';
import { CONNECT_COPY } from '@/stores/connection';
import { HOSTED } from '@/lib/hosted';
import { cn, formatUsd } from '@/lib/utils';
import { ROOT_ID, type ID } from '@/types';
import { useCanDrag } from '../../hooks/useDragDrop';
import { describeFile, fileId, formatBytes } from '../../logic/files';
import { FileRow } from './FileRow';

export interface ImportOptions {
  pdfAI: boolean;
  enrich: boolean;
  organise: boolean;
}

interface PickStepProps {
  files: File[];
  onAdd: (files: File[]) => void;
  onRemove: (file: File) => void;
  onClear: () => void;
  dragging: boolean;
  folderId: ID;
  onFolder: (id: ID) => void;
  folders: { id: ID; label: string }[];
  options: ImportOptions;
  onOptions: (patch: Partial<ImportOptions>) => void;
  hasKey: boolean;
  onConnect: () => void;
  pdfCount: number;
  pdfPages: number;
  pdfCost: number;
}

export function PickStep(p: PickStepProps) {
  const input = useRef<HTMLInputElement>(null);
  const canDrag = useCanDrag();
  const pick = () => input.current?.click();
  const total = p.files.reduce((n, f) => n + f.size, 0);

  return (
    <div className="flex flex-col gap-5 pt-1">
      <input
        ref={input}
        type="file"
        multiple
        accept={IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          p.onAdd(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

      {p.files.length === 0 ? (
        <div
          className={cn(
            'flex flex-col items-center rounded-[22px] border-2 border-dashed px-6 py-9 text-center transition-[border-color,background-color] duration-150 sm:py-11',
            p.dragging ? 'border-accent bg-accent/[0.07]' : 'border-line-strong bg-surface-2/40',
          )}
        >
          <div
            className={cn(
              'grid size-14 place-items-center rounded-[18px] bg-accent-gradient text-on-accent shadow-glow transition-transform duration-200',
              p.dragging && 'scale-110 -rotate-3',
            )}
          >
            <CloudUpload size={26} strokeWidth={1.9} aria-hidden />
          </div>
          <p className="mt-4 text-[16px] font-semibold text-fg">{p.dragging ? 'Drop to add them' : canDrag ? 'Drop files here' : 'Bring in your documents'}</p>
          <p className="mt-1 max-w-[340px] text-[13px] leading-relaxed text-fg-subtle">Word, Excel, CSV, {HOSTED ? '' : 'PDF, '}Markdown, text, web pages, app exports (.json) or a .zip of them.</p>
          <Button variant="primary" icon={Plus} onClick={pick} className="mt-5" data-autofocus>
            Choose files
          </Button>
        </div>
      ) : (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium text-fg-muted tabular">
              {p.files.length === 1 ? '1 file' : `${p.files.length} files`} · {formatBytes(total)}
            </h3>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={p.onClear}>
                Clear
              </Button>
              <Button size="sm" variant="secondary" icon={Plus} onClick={pick}>
                Add files
              </Button>
            </div>
          </div>
          <ul
            data-no-drag
            className={cn(
              'max-h-[264px] divide-y divide-line overflow-y-auto overscroll-contain rounded-[16px] border transition-colors',
              p.dragging ? 'border-accent bg-accent/[0.05]' : 'border-line',
            )}
          >
            {p.files.map((f) => (
              <FileRow key={fileId(f)} file={f} info={describeFile(f, { pdfWithClaude: p.options.pdfAI && !HOSTED })} onRemove={() => p.onRemove(f)} />
            ))}
          </ul>
          {canDrag && <p className="mt-2 text-[12px] text-fg-faint">Tip: drop more files anywhere on this window.</p>}
        </section>
      )}

      <Field label="Save to" htmlFor="import-folder">
        <Select id="import-folder" value={p.folderId} onChange={(e) => p.onFolder(e.target.value)}>
          <option value={ROOT_ID}>Library (top level)</option>
          {p.folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>

      <section className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface-2/30 p-4">
        {!HOSTED && (
          <Switch
            checked={p.options.pdfAI && p.hasKey}
            onChange={(v) => p.onOptions({ pdfAI: v })}
            disabled={!p.hasKey}
            label="Use Claude for PDFs"
            description={
              !p.hasKey
                ? 'PDFs are read by Claude, so they need your Claude account.'
                : p.pdfCount
                  ? `${p.pdfCount === 1 ? 'Your PDF' : `${p.pdfCount} PDFs`}: about ${p.pdfPages} ${p.pdfPages === 1 ? 'page' : 'pages'}, roughly ${formatUsd(p.pdfCost)}.`
                  : 'Claude turns PDFs into clean, editable documents. Costs a little per page.'
            }
          />
        )}
        <Switch
          checked={p.options.enrich && p.hasKey}
          onChange={(v) => p.onOptions({ enrich: v })}
          disabled={!p.hasKey}
          label="Let Claude title, tag and summarise imports"
          description={`Easier to find and organise later. Uses a little of your Claude ${HOSTED ? 'plan' : 'credit'}.`}
        />
        <Switch
          checked={p.options.organise && p.hasKey}
          onChange={(v) => p.onOptions({ organise: v })}
          disabled={!p.hasKey}
          label="Organise afterwards"
          description="Claude suggests where the new documents belong. You review it first."
        />
        {!p.hasKey && (
          <p className="text-[13px] text-fg-muted">
            These options need Claude.{' '}
            <button type="button" onClick={p.onConnect} className="font-medium text-accent-ink hover:underline">
              {HOSTED ? CONNECT_COPY.action : 'Connect your account'}
            </button>
          </p>
        )}
      </section>
    </div>
  );
}
