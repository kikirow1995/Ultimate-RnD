/**
 * Which panels and sheets of the document page are open. One place, so the toolbar, the
 * header, keyboard shortcuts and the panels themselves agree.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/** The side panel (a drawer on desktop, a sheet on phones). */
export type PanelTab = 'ask' | 'notes';
export type DocSheet = 'contents' | 'ai-edit' | 'versions' | 'deeper' | 'update' | 'reading' | 'export';

export interface DocUIState {
  panel: PanelTab | null;
  sheet: DocSheet | null;
  /** The full-screen Markdown editor ('draft': opened on the unsaved text from last time). */
  editor: boolean | 'draft';
  /** Sources shown in the phone citation sheet (every number of the tapped citation). */
  citation: number[] | null;
}

export interface DocUIActions {
  openPanel: (tab: PanelTab) => void;
  togglePanel: (tab: PanelTab) => void;
  closePanel: () => void;
  openSheet: (sheet: DocSheet) => void;
  closeSheet: () => void;
  setEditor: (open: boolean | 'draft') => void;
  /** Show one source, or all of a citation group such as [2, 3]; null closes the sheet. */
  showCitation: (n: number | readonly number[] | null) => void;
}

type Ctx = DocUIState &
  DocUIActions & {
    /** The page opened on a brand-new empty note (straight into the editor). */
    newNote: boolean;
  };

const DocUIContext = createContext<Ctx | null>(null);

export function DocUIProvider({ children, initialEditor = false }: { children: ReactNode; initialEditor?: boolean }) {
  const [state, setState] = useState<DocUIState>({ panel: null, sheet: null, editor: initialEditor, citation: null });
  const actions = useMemo<DocUIActions>(
    () => ({
      openPanel: (tab) => setState((s) => ({ ...s, panel: tab })),
      togglePanel: (tab) => setState((s) => ({ ...s, panel: s.panel === tab ? null : tab })),
      closePanel: () => setState((s) => ({ ...s, panel: null })),
      openSheet: (sheet) => setState((s) => ({ ...s, sheet })),
      closeSheet: () => setState((s) => ({ ...s, sheet: null })),
      setEditor: (editor) => setState((s) => ({ ...s, editor, sheet: editor ? null : s.sheet })),
      showCitation: (n) => setState((s) => ({ ...s, citation: n === null ? null : typeof n === 'number' ? [n] : [...n] })),
    }),
    [],
  );
  const [newNote] = useState(initialEditor);
  const value = useMemo(() => ({ ...state, ...actions, newNote }), [state, actions, newNote]);
  return <DocUIContext.Provider value={value}>{children}</DocUIContext.Provider>;
}

export function useDocUI(): Ctx {
  const ctx = useContext(DocUIContext);
  if (!ctx) throw new Error('useDocUI must be used inside <DocUIProvider>');
  return ctx;
}
