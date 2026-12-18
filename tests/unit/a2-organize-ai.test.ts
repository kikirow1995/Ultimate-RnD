import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ai/call', () => ({ callClaude: vi.fn(), callStructured: vi.fn() }));

import { callStructured } from '@/ai/call';
import { proposeOrganization } from '@/ai/organize';
import { db } from '@/db/db';
import { useSettings } from '@/stores/settings';
import { ROOT_ID, type Doc } from '@/types';
import { doc, flush, folder, resetDb, result, seed } from './a2-fixtures';

const structured = vi.mocked(callStructured);
type StructuredOptions = Parameters<typeof callStructured>[0];

const promptOf = (o: StructuredOptions) => {
  const content = o.messages[0].content;
  return typeof content === 'string' ? content : content.map((b) => String(b.text ?? '')).join('\n');
};
/** Alias → document id, read back from the listing in the prompt. */
function docAliases(prompt: string, docs: Doc[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of prompt.matchAll(/^(D\d+) \| "?([^"|]+?)"? \|/gm)) {
    const d = docs.find((x) => x.title === m[2].trim());
    if (d) out.set(d.id, m[1]);
  }
  return out;
}
function folderAlias(prompt: string, path: string): string {
  const m = new RegExp(`^(F\\d+) \\| ${path.replace(/[/]/g, '\\/')} \\|`, 'm').exec(prompt);
  if (!m) throw new Error(`no alias for ${path}`);
  return m[1];
}

type Answers = Partial<Record<string, (o: StructuredOptions, prompt: string) => unknown>>;
function respond(answers: Answers) {
  structured.mockImplementation((async (o: StructuredOptions) => {
    const make = answers[o.schemaName ?? ''];
    if (!make) throw new Error(`unexpected call ${o.schemaName}`);
    const data = await make(o, promptOf(o));
    return { data, result: result(JSON.stringify(data)) };
  }) as never);
}

const noPlan = { summary: 'Already tidy.', newFolders: [], renameFolders: [], moveFolders: [], moveDocs: [], removeFolders: [] };
const summarised = (id: string, folderId: string, title: string) => doc(id, folderId, { title, summary: `About ${title}.`, content: `${title} text.` });

beforeEach(async () => {
  await resetDb();
  structured.mockReset();
  useSettings.setState((s) => ({ defaults: { ...s.defaults, effort: 'max', models: { ...s.defaults.models, utility: 'claude-utility-test' } } }));
});

describe('proposeOrganization: one go', () => {
  beforeEach(async () => {
    await seed(
      [folder('w', 'Work'), folder('nf', 'New folder'), folder('p', 'Personal')],
      [
        summarised('d1', ROOT_ID, 'Tax return 2025'),
        summarised('d2', ROOT_ID, 'Mortgage offer'),
        summarised('d3', 'nf', 'Client kickoff'),
        summarised('d4', 'w', 'Roadmap'),
        summarised('d5', 'p', 'Holiday plans'),
      ],
    );
  });

  it('turns the answer into a plan with real ids', async () => {
    let seen = '';
    respond({
      organize_plan: (_o, prompt) => {
        seen = prompt;
        const docs = docAliases(prompt, [summarised('d1', '', 'Tax return 2025'), summarised('d2', '', 'Mortgage offer'), summarised('d3', '', 'Client kickoff')]);
        return {
          summary: 'Grouped money matters together.',
          newFolders: [{ key: 'N1', name: 'Money', emoji: '💷', color: 'green', parent: 'root' }],
          renameFolders: [],
          moveFolders: [],
          moveDocs: [
            { doc: docs.get('d1'), folder: 'N1' },
            { doc: docs.get('d2'), folder: 'n1' },
            { doc: docs.get('d3'), folder: `${folderAlias(prompt, 'Work')} (Work)` },
            { doc: 'D99', folder: 'N1' },
          ],
          removeFolders: [],
        };
      },
    });
    const progress: string[] = [];
    const { plan, warnings } = await proposeOrganization({ folderId: ROOT_ID, instructions: 'Keep it simple' }, { onProgress: (m) => progress.push(m) });

    expect(plan.summary).toBe('Grouped money matters together.');
    expect(plan.newFolders).toEqual([{ ref: 'new:1', name: 'Money', emoji: '💷', color: 'green', parentRef: ROOT_ID }]);
    expect(plan.docMoves).toEqual([
      { docId: 'd1', folderRef: 'new:1' },
      { docId: 'd2', folderRef: 'new:1' },
      { docId: 'd3', folderRef: 'w' },
    ]);
    // "New folder" is left empty by the plan, so it is offered for removal.
    expect(plan.deleteEmptyFolderIds).toEqual(['nf']);
    expect(warnings).toEqual(["Skipped 1 suggestion that didn't match anything in your library."]);
    expect(progress).toEqual(['Looking through your library…', 'Designing a tidy structure…', 'Checking the plan…']);

    const call = structured.mock.calls[0][0];
    expect(call).toMatchObject({ kind: 'organize', model: 'claude-utility-test', effort: 'high', schemaName: 'organize_plan' });
    expect(seen).toContain('Organise the whole library.');
    expect(seen).toContain('<instructions>\nKeep it simple\n</instructions>');
    expect(seen).toMatch(/^F\d+ \| New folder \| 1 document, 0 folders$/m);
    expect(seen).toMatch(/^D\d+ \| "Tax return 2025" \| in root \| note \| added \d{4}-\d{2}, last used \d{4}-\d{2} \| about: About Tax return 2025\.$/m);
    expect(seen).toMatch(/Today's date: /);
  });

  it('summarises documents that have none before planning', async () => {
    await db.docs.put(doc('d6', ROOT_ID, { title: 'Untitled note', content: 'Notes about the quarterly budget and travel costs for the team offsite.' }));
    respond({
      document_metadata: () => ({
        docs: [{ ref: 'D1', title: 'Offsite budget notes', emoji: '💰', subtitle: 'Budget', summary: 'Budget for the offsite.', tags: ['budget'], takeaways: [] }],
      }),
      organize_plan: () => noPlan,
    });
    const progress: string[] = [];
    await proposeOrganization({ folderId: ROOT_ID }, { onProgress: (m) => progress.push(m) });
    expect(structured.mock.calls.map(([o]) => o.schemaName)).toEqual(['document_metadata', 'organize_plan']);
    expect(progress).toContain('Summarising documents (1 of 1)…');
    expect(promptOf(structured.mock.calls[1][0])).toContain('"Offsite budget notes"');
    expect(promptOf(structured.mock.calls[1][0])).toContain('about: Budget for the offsite.');
  });

  it('keeps going with a warning when summarising fails', async () => {
    await db.docs.put(doc('d6', ROOT_ID, { title: 'Untitled note', content: 'Notes about the quarterly budget and travel costs for the team offsite.' }));
    respond({
      document_metadata: () => {
        throw new Error('Claude had a problem');
      },
      organize_plan: () => noPlan,
    });
    const { warnings } = await proposeOrganization({ folderId: ROOT_ID });
    expect(warnings).toEqual(["Couldn't summarise 1 document, so Claude went by its title and opening text."]);
  });

  it('only touches what is in scope', async () => {
    await db.folders.put(folder('c', 'Clients', 'w'));
    respond({
      organize_plan: (_o, prompt) => ({
        summary: 'Moved things.',
        newFolders: [{ key: 'N1', name: 'Archive', emoji: '🗄️', color: 'slate', parent: 'root' }],
        renameFolders: [
          { folder: folderAlias(prompt, 'Work / Clients'), name: 'Customers', emoji: '🤝' },
          { folder: 'Work', name: 'Job', emoji: '💼' },
        ],
        moveFolders: [{ folder: folderAlias(prompt, 'Work / Clients'), parent: 'N1' }],
        moveDocs: [{ doc: 'D1', folder: 'Personal' }],
        removeFolders: [],
      }),
    });
    const { plan } = await proposeOrganization({ folderId: 'w' });
    const prompt = promptOf(structured.mock.calls[0][0]);
    expect(prompt).toContain('Organise the folder "Work" and everything in it.');
    expect(prompt).toMatch(/^F1 \| Work \| 1 document, 1 folder \| fixed: the folder being organised$/m);
    expect(prompt).not.toContain('Holiday plans');
    // The scope folder itself can't be renamed; "Personal" is outside the scope.
    expect(plan.folderRenames).toEqual([{ folderId: 'c', name: 'Customers', emoji: '🤝' }]);
    expect(plan.newFolders).toEqual([{ ref: 'new:1', name: 'Archive', emoji: '🗄️', color: 'slate', parentRef: 'w' }]);
    expect(plan.folderMoves).toEqual([{ folderId: 'c', parentRef: 'new:1' }]);
    expect(plan.docMoves).toEqual([]);
  });

  it('organises a selection: only the chosen documents and folders', async () => {
    respond({
      organize_plan: (_o, prompt) => ({
        summary: 'Filed the new imports.',
        newFolders: [],
        renameFolders: [{ folder: folderAlias(prompt, 'New folder'), name: 'Clients', emoji: '🤝' }],
        moveFolders: [],
        moveDocs: [
          { doc: 'D1', folder: folderAlias(prompt, 'Work') },
          { doc: 'Roadmap', folder: 'Personal' },
        ],
        removeFolders: [],
      }),
    });
    const { plan } = await proposeOrganization({ folderId: ROOT_ID, docIds: ['d1'], folderIds: ['nf'] });
    const prompt = promptOf(structured.mock.calls[0][0]);
    expect(prompt).toContain('Organise 1 selected document and 1 selected folder.');
    expect(prompt).toMatch(/^F\d+ \| Personal \| 1 document, 0 folders \| fixed$/m);
    expect(plan.folderRenames).toEqual([{ folderId: 'nf', name: 'Clients', emoji: '🤝' }]);
    expect(plan.docMoves).toEqual([{ docId: 'd1', folderRef: 'w' }]);
  });

  it('says so when the folder is gone, and skips Claude when there is nothing to do', async () => {
    await expect(proposeOrganization({ folderId: 'missing' })).rejects.toThrow('This folder no longer exists. Pick another folder to organise.');
    await db.folders.put(folder('empty', 'Empty'));
    const { plan } = await proposeOrganization({ folderId: 'empty', deep: false });
    expect(plan.summary).toBe('There’s nothing here to organise yet.');
    expect(structured).not.toHaveBeenCalled();
  });

  it('passes the signal on and stops when it is aborted', async () => {
    const controller = new AbortController();
    structured.mockImplementation((async (o: StructuredOptions) => {
      expect(o.signal).toBe(controller.signal);
      controller.abort();
      throw Object.assign(new Error('Request was aborted.'), { name: 'AbortError' });
    }) as never);
    await expect(proposeOrganization({ folderId: ROOT_ID }, { signal: controller.signal })).rejects.toThrow('aborted');
  });
});

describe('proposeOrganization: large libraries', () => {
  it('designs the structure first, then files documents in batches', async () => {
    const docs = Array.from({ length: 130 }, (_, i) => summarised(`d${i}`, ROOT_ID, `Paper ${String(i).padStart(3, '0')}`));
    await seed([folder('old', 'Stuff')], docs);
    let firstFilingDone = false;
    let filingCalls = 0;
    respond({
      organize_structure: (_o, prompt) => {
        expect(prompt).toMatch(/^D1 \| Paper 000 \| root \| \d{4}-\d{2}$/m);
        return {
          summary: 'Split the papers in two.',
          newFolders: [
            { key: 'N1', name: 'Even papers', emoji: '📗', color: 'green', parent: 'root', purpose: 'even numbers' },
            { key: 'N2', name: 'Odd papers', emoji: '📙', color: 'orange', parent: 'N1', purpose: 'odd numbers' },
          ],
          renameFolders: [],
          moveFolders: [],
          removeFolders: [folderAlias(prompt, 'Stuff')],
        };
      },
      organize_filing: async (o, prompt) => {
        const index = filingCalls++;
        if (index === 0) {
          await flush();
          firstFilingDone = true;
        } else expect(firstFilingDone).toBe(true);
        const blocks = o.messages[0].content as Record<string, unknown>[];
        expect(blocks[0]).toMatchObject({ type: 'text', cache_control: { type: 'ephemeral' } });
        expect(blocks[0].text).toContain('N1 | Even papers | new: even numbers');
        expect(blocks[0].text).toContain('N2 | Even papers / Odd papers | new: odd numbers');
        const lines = [...prompt.matchAll(/^(D\d+) \| "Paper (\d+)"/gm)];
        return {
          placements: lines
            .filter(([, , n]) => n !== '007')
            .map(([, alias, n]) => ({ doc: alias, folder: Number(n) % 2 ? 'N2' : 'N1' })),
        };
      },
    });
    const progress: string[] = [];
    const { plan, warnings } = await proposeOrganization({ folderId: ROOT_ID }, { onProgress: (m) => progress.push(m) });

    expect(structured.mock.calls.map(([o]) => o.schemaName)).toEqual(['organize_structure', 'organize_filing', 'organize_filing', 'organize_filing']);
    expect(structured.mock.calls[1][0].effort).toBe('medium');
    expect(plan.newFolders.map((n) => [n.ref, n.parentRef])).toEqual([
      ['new:1', ROOT_ID],
      ['new:2', 'new:1'],
    ]);
    expect(plan.docMoves).toHaveLength(129);
    expect(plan.docMoves.find((m) => m.docId === 'd8')).toEqual({ docId: 'd8', folderRef: 'new:1' });
    expect(plan.docMoves.find((m) => m.docId === 'd9')).toEqual({ docId: 'd9', folderRef: 'new:2' });
    expect(plan.deleteEmptyFolderIds).toEqual(['old']);
    expect(warnings).toEqual(["1 document stayed where it was because Claude didn't place it."]);
    expect(progress).toContain('Designing the folder structure…');
    expect(progress).toContain('Filing documents (130 of 130)…');
  });
});
