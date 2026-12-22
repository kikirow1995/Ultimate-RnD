/**
 * Transient UI state: toasts, confirmation dialogs, the command palette, and
 * "prefill" handed to the research composer from anywhere in the app.
 */
import { create } from 'zustand';
import type { OpenProblem } from '@/db/errors';
import type { Depth, Destination, ID, ResearchTeam } from '@/types';
import { uid } from '@/lib/utils';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';

export interface Toast {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
  /** ms; 0 = sticky until dismissed. */
  duration: number;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

export interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
}

interface PendingPrompt extends PromptOptions {
  resolve: (value: string | null) => void;
}

/** Data to pre-fill the research composer with. */
export interface ComposerPrefill {
  topic?: string;
  instructions?: string;
  templateId?: string;
  depth?: Depth;
  destination?: Destination;
  appendToDocId?: ID;
  /** With `appendToDocId`: bring that document up to date instead of adding to it. */
  update?: boolean;
  /** Who does the work (an earlier run's team, say). Without it the saved defaults apply. */
  team?: ResearchTeam;
  /** Open with the model picker in view: the model it would use isn't available. */
  focus?: 'models';
}

interface UIStore {
  toasts: Toast[];
  confirm: PendingConfirm | null;
  prompt: PendingPrompt | null;
  paletteOpen: boolean;
  composerPrefill: ComposerPrefill | null;
  /** Desktop sidebar collapsed. */
  sidebarCollapsed: boolean;
  /** The library couldn't be opened: nothing can be read or saved. */
  openProblem: OpenProblem | null;
  pushToast: (t: Omit<Toast, 'id' | 'tone' | 'duration'> & Partial<Pick<Toast, 'tone' | 'duration'>>) => string;
  dismissToast: (id: string) => void;
  /** Keep a toast up while the pointer is on it or focus is in it (its timer waits). */
  holdToast: (id: string, held: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setComposerPrefill: (p: ComposerPrefill | null) => void;
  setSidebarCollapsed: (v: boolean) => void;
}

/**
 * Toasts the pointer or keyboard is on don't time out under them (an Undo has to stay reachable):
 * one whose time ran out while held closes a moment after it's let go.
 */
const heldToasts = new Set<string>();
const overdueToasts = new Set<string>();
const TOAST_GRACE_MS = 2000;

function expireToast(id: string) {
  if (heldToasts.has(id)) overdueToasts.add(id);
  else useUI.getState().dismissToast(id);
}

/** The desktop sidebar's collapsed state is remembered on this device. */
const SIDEBAR_KEY = 'urnd-sidebar-collapsed';

function readSidebarCollapsed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

export const useUI = create<UIStore>()((set) => ({
  toasts: [],
  confirm: null,
  prompt: null,
  paletteOpen: false,
  composerPrefill: null,
  sidebarCollapsed: readSidebarCollapsed(),
  openProblem: null,
  pushToast: (t) => {
    const id = uid('t_');
    const toast: Toast = { tone: 'neutral', duration: t.action ? 6000 : 3800, ...t, id };
    set((s) => ({ toasts: [...s.toasts.slice(-3), toast] }));
    if (toast.duration > 0) setTimeout(() => expireToast(id), toast.duration);
    return id;
  },
  dismissToast: (id) => {
    heldToasts.delete(id);
    overdueToasts.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  holdToast: (id, held) => {
    if (held) {
      heldToasts.add(id);
      return;
    }
    heldToasts.delete(id);
    if (overdueToasts.delete(id)) setTimeout(() => expireToast(id), TOAST_GRACE_MS);
  },
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setComposerPrefill: (composerPrefill) => set({ composerPrefill }),
  setSidebarCollapsed: (sidebarCollapsed) => {
    try {
      if (sidebarCollapsed) localStorage.setItem(SIDEBAR_KEY, '1');
      else localStorage.removeItem(SIDEBAR_KEY);
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
    set({ sidebarCollapsed });
  },
}));

/** Show a toast from anywhere. */
export const toast = (t: Parameters<UIStore['pushToast']>[0]) => useUI.getState().pushToast(t);

/** Promise-based confirmation dialog: `if (await confirmDialog({...})) ...` */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useUI.setState({
      confirm: {
        ...opts,
        resolve: (ok) => {
          useUI.setState({ confirm: null });
          resolve(ok);
        },
      },
    });
  });
}

/** Promise-based text prompt: resolves to the entered text, or null if cancelled. */
export function promptDialog(opts: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    useUI.setState({
      prompt: {
        ...opts,
        resolve: (value) => {
          useUI.setState({ prompt: null });
          resolve(value);
        },
      },
    });
  });
}
