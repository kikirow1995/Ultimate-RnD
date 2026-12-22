/**
 * Import files into a folder: pick or drop files, choose options, watch per-file progress,
 * then see what was created and what was skipped (and why).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Sparkles, Square, Upload } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, Sheet } from '@/components/ui';
import { importFiles, type ImportResult } from '@/features/data/importFiles';
import { useModelInfo } from '@/lib/modelsLive';
import { useConnected } from '@/stores/connection';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { truncate } from '@/lib/utils';
import { ROOT_ID, type ID } from '@/types';
import { useFolderIndex } from '../hooks/useLibraryData';
import { isFileDrag } from '../logic/dnd';
import { describeFile, estimatePdfCost, estimatePdfPages, fileId, mergeFiles } from '../logic/files';
import { folderOptions, pathLabel } from '../logic/tree';
import { closeSheet, openOrganizer, useSheets, type ImporterRequest } from '../sheets';
import { isAbortLike, toProblem } from './aiProblem';
import { PickStep, type ImportOptions } from './importer/PickStep';
import { ProgressStep, type ImportProgress } from './importer/ProgressStep';
import { ResultStep, type EnrichNote } from './importer/ResultStep';
import { useSticky } from './useSticky';
import { HOSTED } from '@/lib/hosted';

const closeImporter = () => closeSheet('importer');

type Phase = 'pick' | 'importing' | 'enriching' | 'done';

export function Importer() {
  const req = useSheets((s) => s.importer);
  const nonce = useSheets((s) => s.nonce);
  const shown = useSticky(req);
  if (!shown) return null;
  return <ImporterDialog key={nonce} open={!!req} req={shown} />;
}

function ImporterDialog({ open, req }: { open: boolean; req: ImporterRequest }) {
  const index = useFolderIndex();
  const hasKey = useConnected();
  const utility = useSettings((s) => s.defaults.models.utility);
  const model = useModelInfo(utility);

  const [files, setFiles] = useState<File[]>(() => mergeFiles([], req.files));
  const [folderId, setFolderId] = useState<ID>(req.folderId);
  const [options, setOptions] = useState<ImportOptions>({ pdfAI: true, enrich: false, organise: false });
  const [phase, setPhase] = useState<Phase>('pick');
  const [progress, setProgress] = useState<ImportProgress>({ done: 0, total: 0, name: '' });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [enrichNote, setEnrichNote] = useState<EnrichNote | null>(null);
  const [dragging, setDragging] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const onClose = useCallback(() => {
    abortRef.current?.abort();
    closeImporter();
  }, []);

  const add = useCallback((incoming: File[]) => {
    if (incoming.length) setFiles((cur) => mergeFiles(cur, incoming));
  }, []);

  // While picking, files dropped anywhere on the window are added to the list.
  useEffect(() => {
    if (!open || phase !== 'pick') return;
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!isFileDrag(e.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (!isFileDrag(e.dataTransfer)) return;
      e.preventDefault();
      add(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [open, phase, add]);

  const folderList = useMemo(() => (index ? folderOptions(index) : []), [index]);
  const target = index && (folderId === ROOT_ID || index.byId.has(folderId)) ? folderId : ROOT_ID;
  const destination = target === ROOT_ID ? 'your Library' : `“${truncate(index ? pathLabel(target, index.byId) : '', 48)}”`;
  const pdfAI = options.pdfAI && hasKey && !HOSTED;

  const pdf = useMemo(() => {
    const pdfs = files.filter((f) => describeFile(f, { pdfWithClaude: true }).kind === 'pdf');
    const pages = pdfs.reduce((n, f) => n + estimatePdfPages(f.size), 0);
    return { count: pdfs.length, pages, cost: estimatePdfCost(pages, model) };
  }, [files, model]);
  const importable = files.filter((f) => !describeFile(f, { pdfWithClaude: pdfAI }).problem).length;

  const connect = () => {
    onClose();
    go(paths.settings('account'));
  };

  const start = async () => {
    if (!importable) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('importing');
    setProgress({ done: 0, total: files.length, name: files[0]?.name ?? '' });
    try {
      const res = await importFiles(files, {
        folderId: target,
        useAI: pdfAI,
        signal: controller.signal,
        onProgress: (done, total, name) => setProgress({ done, total, name }),
      });
      setResult(res);
      if (options.enrich && hasKey && res.created.length && !controller.signal.aborted) {
        setPhase('enriching');
        setProgress({ done: 0, total: res.created.length, name: '' });
        try {
          const { enrichDocs } = await import('@/ai/enrich');
          await enrichDocs(
            res.created.map((d) => d.id),
            { signal: controller.signal, onProgress: (done, total) => setProgress({ done, total, name: '' }) },
          );
          setEnrichNote({ ok: true, text: 'Claude added titles, tags and summaries.' });
        } catch (err) {
          if (isAbortLike(err, controller.signal)) {
            setEnrichNote({ ok: false, text: 'Stopped before Claude finished. The documents are saved as they are.' });
          } else {
            console.error('[library] enrich after import failed', err);
            const p = await toProblem(err, 'Tagging and summarising');
            setEnrichNote({ ok: false, text: `${p.title}. ${p.message} The documents are saved as they are.` });
          }
        }
      }
      setPhase('done');
    } catch (err) {
      console.error('[library] import failed', err);
      const p = await toProblem(err, 'Importing');
      toast({ title: 'Couldn’t import the files', description: p.message, tone: 'danger' });
      setPhase('pick');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const created = result?.created ?? [];
  const openFolder = () => {
    onClose();
    go(paths.library(target));
  };
  const organiseNow = () => {
    const n = created.length;
    onClose();
    openOrganizer({ folderId: target, docIds: created.map((d) => d.id), selectionLabel: n === 1 ? 'The new import' : `${n} new imports` });
  };

  const footer =
    phase === 'pick' ? (
      <>
        <Button variant="ghost" onClick={onClose} className="max-sm:hidden">
          Cancel
        </Button>
        <Button variant="primary" icon={Upload} onClick={() => void start()} disabled={!importable} className="max-sm:flex-1">
          {importable ? `Import ${importable} ${importable === 1 ? 'file' : 'files'}` : 'Import'}
        </Button>
      </>
    ) : phase === 'importing' || phase === 'enriching' ? (
      <Button variant="secondary" icon={Square} onClick={() => abortRef.current?.abort()} className="max-sm:flex-1">
        Stop
      </Button>
    ) : (
      <>
        <Button variant="ghost" onClick={onClose} className="mr-auto">
          Done
        </Button>
        {created.length > 0 && (
          <Button variant={options.organise && hasKey ? 'secondary' : 'primary'} icon={FolderOpen} onClick={openFolder}>
            {target === ROOT_ID ? 'Open Library' : 'Open folder'}
          </Button>
        )}
        {created.length > 0 && options.organise && hasKey && (
          <Button variant="primary" icon={Sparkles} onClick={organiseNow}>
            Organise them
          </Button>
        )}
      </>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={phase === 'done' ? 'Import finished' : 'Import files'}
      description={phase === 'pick' ? `Into ${destination}` : undefined}
      size="md"
      tall
      dismissible={phase === 'pick' || phase === 'done'}
      footer={footer}
    >
      {phase === 'pick' ? (
        <PickStep
          files={files}
          onAdd={add}
          onRemove={(f) => setFiles((cur) => cur.filter((x) => fileId(x) !== fileId(f)))}
          onClear={() => setFiles([])}
          dragging={dragging}
          folderId={target}
          onFolder={setFolderId}
          folders={folderList}
          options={options}
          onOptions={(patch) => setOptions((o) => ({ ...o, ...patch }))}
          hasKey={hasKey}
          onConnect={connect}
          pdfCount={pdf.count}
          pdfPages={pdf.pages}
          pdfCost={pdf.cost}
        />
      ) : phase === 'importing' || phase === 'enriching' ? (
        <ProgressStep phase={phase} progress={progress} files={files} pdfAI={pdfAI} />
      ) : result ? (
        <ResultStep
          result={result}
          enrichNote={enrichNote}
          destination={destination}
          onOpenDoc={(id) => {
            onClose();
            go(paths.doc(id));
          }}
        />
      ) : null}
    </Sheet>
  );
}
