/**
 * "Organise with AI": choose a scope and guidance, let Claude propose a structure, review it
 * as a before/after tree, then apply it (with Undo).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, LibraryBig, Sparkles, Square } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button, Sheet, Spinner } from '@/components/ui';
import { applyOrganizePlan, normalizeOrganizePlan, previewOrganizePlan } from '@/db/organize';
import { CONNECT_COPY, useConnected } from '@/stores/connection';
import { toast } from '@/stores/ui';
import { truncate } from '@/lib/utils';
import { ROOT_ID, type FolderColor, type ID, type OrganizePlan } from '@/types';
import type { DocMetaChange, OrganizeScope } from '@/ai/organize';
import { folderCountsLabel } from '../components/FolderCard';
import { useLibraryData } from '../hooks/useLibraryData';
import { selectionInstruction } from '../logic/instructions';
import {
  currentTree,
  describePlanStats,
  initiallyOpen,
  markPlanned,
  planChangeCount,
  planChoices,
  refName,
  restrictPlan,
  scopeSize,
  setGroupSkipped,
  skipPlanItems,
  type PlanChoiceGroup,
} from '../logic/plan';
import { describeItems } from '../logic/selection';
import { statsFor } from '../logic/tree';
import { undoOrganisation } from '../ops';
import { closeSheet, useSheets, type OrganizerRequest } from '../sheets';
import { isAbortLike, toProblem, type AiProblem } from './aiProblem';
import { Review, NothingToChange, describeMetadata, type ReviewView } from './organizer/Review';
import { Setup, type ScopeKind, type ScopeOption } from './organizer/Setup';
import { Working } from './organizer/Working';
import { useSticky } from './useSticky';
import { HOSTED } from '@/lib/hosted';

const closeOrganizer = () => closeSheet('organizer');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type Step = { kind: 'setup' } | { kind: 'working' } | { kind: 'review'; plan: OrganizePlan; warnings: string[]; metadata: DocMetaChange[] };

export function Organizer() {
  const req = useSheets((s) => s.organizer);
  const nonce = useSheets((s) => s.nonce);
  const shown = useSticky(req);
  if (!shown) return null;
  return <OrganizerDialog key={nonce} open={!!req} req={shown} />;
}

function OrganizerDialog({ open, req }: { open: boolean; req: OrganizerRequest }) {
  const data = useLibraryData();
  const hasKey = useConnected();
  const selDocIds = useMemo(() => req.docIds ?? [], [req.docIds]);
  const selFolderIds = useMemo(() => req.folderIds ?? [], [req.folderIds]);
  const hasSelection = selDocIds.length + selFolderIds.length > 0;
  const folder = req.folderId !== ROOT_ID ? data?.index.byId.get(req.folderId) : undefined;

  const [step, setStep] = useState<Step>({ kind: 'setup' });
  const [scope, setScope] = useState<ScopeKind>(hasSelection ? 'selection' : req.folderId !== ROOT_ID ? 'folder' : 'library');
  const [deep, setDeep] = useState(true);
  const [instructions, setInstructions] = useState('');
  const [problem, setProblem] = useState<AiProblem | null>(null);
  const [message, setMessage] = useState('');
  const [view, setView] = useState<ReviewView>('after');
  const [openRefs, setOpenRefs] = useState<Set<string> | null>(null);
  const [removeEmpty, setRemoveEmpty] = useState(true);
  /** Changes unticked in the review (document ids, folder ids, new-folder refs). */
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set());
  const [saveMetadata, setSaveMetadata] = useState(true);
  const [applying, setApplying] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const onClose = useCallback(() => {
    abortRef.current?.abort();
    closeOrganizer();
  }, []);

  // A folder scope whose folder disappeared falls back to the whole library.
  const effectiveScope: ScopeKind = scope === 'folder' && data && !folder ? 'library' : scope;
  const scopeFolderId = effectiveScope === 'library' ? ROOT_ID : req.folderId;

  const options = useMemo<ScopeOption[]>(() => {
    if (!data) return [];
    const out: ScopeOption[] = [];
    if (hasSelection)
      out.push({ kind: 'selection', title: req.selectionLabel ?? `${selDocIds.length + selFolderIds.length} selected`, detail: describeItems(selDocIds.length, selFolderIds.length), icon: CheckCircle2 });
    if (folder) out.push({ kind: 'folder', title: folder.name, detail: folderCountsLabel(statsFor(data.index, folder.id)), folder });
    out.push({ kind: 'library', title: 'Whole library', detail: `${plural(data.docs.length, 'document')} · ${plural(data.folders.length, 'folder')}`, icon: LibraryBig });
    return out;
  }, [data, hasSelection, folder, req.selectionLabel, selDocIds.length, selFolderIds.length]);

  const size = useMemo(() => (data ? scopeSize(data.index, scopeFolderId, deep) : { docs: 0, folders: 0 }), [data, scopeFolderId, deep]);
  const tooSmall = !!data && effectiveScope !== 'selection' && size.docs + size.folders < 2;
  const where = effectiveScope === 'library' ? 'Library (top level)' : `“${truncate(folder?.name ?? '', 30)}”`;
  const scopeLabel =
    effectiveScope === 'selection'
      ? (req.selectionLabel ?? describeItems(selDocIds.length, selFolderIds.length))
      : effectiveScope === 'folder'
        ? `“${truncate(folder?.name ?? 'this folder', 30)}”`
        : 'your Library';
  const label = `Organised ${scopeLabel}`;

  const connect = () => {
    onClose();
    go(paths.settings('account'));
  };

  const run = async () => {
    if (!data) return;
    setProblem(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setMessage('Getting started…');
    setStep({ kind: 'working' });
    const selection = effectiveScope === 'selection' ? { docIds: selDocIds, folderIds: selFolderIds } : null;
    let guidance = instructions.trim();
    if (selection) {
      const titles = new Map(data.docs.map((d) => [d.id, d.title]));
      const names = [...selDocIds.map((id) => titles.get(id) ?? ''), ...selFolderIds.map((id) => data.index.byId.get(id)?.name ?? '')].filter(Boolean);
      guidance = [guidance, selectionInstruction(names)].filter(Boolean).join('\n\n');
    }
    // The selection rides along for organisers that can use it; the plan is trimmed to it below either way.
    const scopeArg: OrganizeScope & { docIds?: ID[]; folderIds?: ID[] } = {
      folderId: scopeFolderId,
      deep: selection ? true : deep,
      ...(guidance ? { instructions: guidance } : {}),
      ...(selection ?? {}),
    };
    try {
      const { proposeOrganization } = await import('@/ai/organize');
      const res = await proposeOrganization(scopeArg, {
        signal: controller.signal,
        onProgress: (m) => {
          if (!controller.signal.aborted && m) setMessage(m);
        },
      });
      if (controller.signal.aborted) return;
      let { plan, warnings } = res;
      const metadata = res.metadata ?? [];
      if (selection) {
        const trimmed = normalizeOrganizePlan(restrictPlan(plan, selection), data.folders, data.docs);
        plan = trimmed.plan;
        warnings = [...warnings, ...trimmed.warnings];
      }
      setOpenRefs(null);
      setView('after');
      setRemoveEmpty(true);
      setSkip(new Set());
      setSaveMetadata(true);
      setStep({ kind: 'review', plan, warnings, metadata });
    } catch (err) {
      if (isAbortLike(err, controller.signal)) return;
      console.error('[library] organiser failed', err);
      setProblem(await toProblem(err, 'AI organising'));
      setStep({ kind: 'setup' });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setStep({ kind: 'setup' });
  };

  /* Review data */
  const review = step.kind === 'review' ? step : null;
  const preview = useMemo(() => {
    if (!review || !data) return null;
    try {
      let plan = removeEmpty ? review.plan : { ...review.plan, deleteEmptyFolderIds: [] };
      // Unticked changes: re-check what's left (a folder that keeps a document can't be removed,
      // a new folder nothing goes into isn't created).
      if (skip.size) plan = normalizeOrganizePlan(skipPlanItems(plan, skip), data.folders, data.docs).plan;
      const { root, stats } = previewOrganizePlan(plan, data.folders, data.docs);
      const before = markPlanned(currentTree(data.index, ROOT_ID), plan);
      return { plan, after: root, stats, before };
    } catch (err) {
      console.error('[library] preview failed', err);
      return null;
    }
  }, [review, data, removeEmpty, skip]);

  const defaultOpen = useMemo(() => (preview ? new Set([...initiallyOpen(preview.after), ...initiallyOpen(preview.before)]) : new Set<string>()), [preview]);
  const openSet = openRefs ?? defaultOpen;
  const toggle = (ref: string) =>
    setOpenRefs((cur) => {
      const next = new Set(cur ?? defaultOpen);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });

  const lookups = useMemo(() => {
    if (!review || !data) return null;
    const colors = new Map<string, FolderColor | undefined>(review.plan.newFolders.map((n) => [n.ref, n.color]));
    const dest = new Map(review.plan.docMoves.map((m) => [m.docId, refName(m.folderRef, review.plan, data.index)]));
    const renames = new Map(review.plan.folderRenames.map((r) => [r.folderId, r.name]));
    const folderDest = new Map(review.plan.folderMoves.map((m) => [m.folderId, refName(m.parentRef, review.plan, data.index)]));
    return {
      colorOf: (ref: string) => (colors.has(ref) ? colors.get(ref) : data.index.byId.get(ref)?.color),
      destinationOf: (id: ID) => dest.get(id),
      oldNameOf: (ref: string) => data.index.byId.get(ref)?.name,
      newNameOf: (ref: string) => renames.get(ref),
      folderDestinationOf: (ref: string) => folderDest.get(ref),
      removed: new Set(removeEmpty ? review.plan.deleteEmptyFolderIds : []),
    };
  }, [review, data, removeEmpty]);

  const choices = useMemo(() => {
    if (!review || !data) return [];
    const docs = new Map(data.docs.map((d) => [d.id, d]));
    return planChoices(review.plan, data.index, docs, skip);
  }, [review, data, skip]);
  const toggleChoice = (key: string) =>
    setSkip((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const groupChoice = (group: PlanChoiceGroup, skipped: boolean) => setSkip((cur) => setGroupSkipped(cur, group, skipped));
  const metadataCounts = useMemo(() => {
    const list = review?.metadata ?? [];
    return {
      docs: list.length,
      summaries: list.filter((c) => c.patch.summary).length,
      tags: list.filter((c) => c.patch.tags).length,
      titles: list.filter((c) => c.patch.title).length,
    };
  }, [review]);

  const changes = preview ? planChangeCount(preview.plan) : 0;
  const anyChanges = review ? planChangeCount(review.plan) > 0 : false;
  // What Claude wrote about the documents is worth keeping even when nothing needs to move.
  const canApply = changes > 0 || (saveMetadata && metadataCounts.docs > 0);

  const apply = async () => {
    if (!preview || !canApply) return;
    setApplying(true);
    try {
      const done = changes ? label : 'Saved what Claude wrote';
      const snapshotId = await applyOrganizePlan(preview.plan, done, { metadata: saveMetadata ? review?.metadata : [] });
      closeOrganizer();
      toast({
        title: done,
        description: changes ? describePlanStats(preview.stats) : describeMetadata(metadataCounts),
        tone: 'success',
        duration: 10000,
        action: { label: 'Undo', onClick: () => void undoOrganisation(snapshotId, done) },
      });
    } catch (err) {
      console.error('[library] apply plan failed', err);
      setApplying(false);
      const p = await toProblem(err, 'Applying the plan');
      toast({ title: 'Couldn’t apply the changes', description: p.message, tone: 'danger' });
    }
  };

  const footer =
    step.kind === 'setup' ? (
      <>
        <Button variant="ghost" onClick={onClose} className="max-sm:hidden">
          Cancel
        </Button>
        {hasKey ? (
          <Button variant="primary" icon={Sparkles} onClick={() => void run()} disabled={!data || tooSmall} className="max-sm:flex-1">
            Suggest a structure
          </Button>
        ) : (
          <Button variant="primary" onClick={connect} className="max-sm:flex-1">
            {HOSTED ? CONNECT_COPY.action : 'Connect Claude'}
          </Button>
        )}
      </>
    ) : step.kind === 'working' ? (
      <Button variant="secondary" icon={Square} onClick={stop} className="max-sm:flex-1">
        Stop
      </Button>
    ) : (
      <>
        <Button variant="ghost" icon={ChevronLeft} onClick={() => setStep({ kind: 'setup' })} disabled={applying} className="mr-auto">
          Back
        </Button>
        {anyChanges ? (
          <Button variant="primary" onClick={() => void apply()} loading={applying} disabled={!preview || !canApply}>
            Apply changes
          </Button>
        ) : metadataCounts.docs ? (
          <>
            <Button variant="ghost" onClick={onClose} disabled={applying}>
              Don’t save
            </Button>
            <Button variant="primary" onClick={() => void apply()} loading={applying}>
              Save them
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        )}
      </>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={step.kind === 'review' ? 'Review the plan' : 'Organise with AI'}
      description={step.kind === 'review' && preview && changes ? describePlanStats(preview.stats) : undefined}
      size="lg"
      tall
      dismissible={step.kind !== 'working' && !applying}
      footer={footer}
    >
      {!data ? (
        <div className="grid place-items-center py-20">
          <Spinner size={24} />
        </div>
      ) : step.kind === 'setup' ? (
        <Setup
          options={options}
          scope={effectiveScope}
          onScope={setScope}
          showDeep={effectiveScope !== 'selection'}
          deep={deep}
          onDeep={setDeep}
          deepHint={deep ? `Everything inside, however deep: ${plural(size.docs, 'document')}.` : `Only what’s directly in ${where}.`}
          instructions={instructions}
          onInstructions={setInstructions}
          hasKey={hasKey}
          problem={problem}
          onConnect={connect}
          tooSmall={tooSmall}
        />
      ) : step.kind === 'working' ? (
        <Working message={message} scopeLabel={scopeLabel} />
      ) : !preview || !lookups ? (
        <p className="py-16 text-center text-[14px] text-fg-muted">This plan couldn’t be previewed. Go back and try again.</p>
      ) : !anyChanges ? (
        <NothingToChange summary={preview.plan.summary} metadata={metadataCounts} />
      ) : (
        <Review
          plan={preview.plan}
          warnings={step.warnings}
          stats={preview.stats}
          after={preview.after}
          before={preview.before}
          view={view}
          onView={setView}
          open={openSet}
          onToggle={toggle}
          colorOf={lookups.colorOf}
          destinationOf={lookups.destinationOf}
          oldNameOf={lookups.oldNameOf}
          newNameOf={lookups.newNameOf}
          folderDestinationOf={lookups.folderDestinationOf}
          emptyCount={step.plan.deleteEmptyFolderIds.length}
          removeEmpty={removeEmpty}
          onRemoveEmpty={setRemoveEmpty}
          removed={lookups.removed}
          choices={choices}
          onToggleChoice={toggleChoice}
          onGroupChoice={groupChoice}
          metadata={metadataCounts}
          saveMetadata={saveMetadata}
          onSaveMetadata={setSaveMetadata}
        />
      )}
    </Sheet>
  );
}
