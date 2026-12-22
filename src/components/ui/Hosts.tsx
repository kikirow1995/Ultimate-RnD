import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Sparkles, X, XCircle } from 'lucide-react';
import { useUI, type ToastTone } from '@/stores/ui';
import { useHotkeys } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Input } from './Field';

const toneIcon: Record<ToastTone, typeof Info> = {
  neutral: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  accent: Sparkles,
};
const toneColor: Record<ToastTone, string> = {
  neutral: 'text-fg-subtle',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  accent: 'text-accent-ink',
};

/** Renders toasts (top on phones, bottom-right on desktop), above sheets and dialogs. Mount once in the app shell. */
export function Toaster() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismissToast);
  const holdToast = useUI((s) => s.holdToast);
  // Why each toast is held open: the pointer is on it, or focus is in it.
  const holds = useRef(new Map<string, Set<'pointer' | 'focus'>>());
  const hold = (id: string, why: 'pointer' | 'focus', on: boolean) => {
    const reasons = holds.current.get(id) ?? new Set();
    if (on) reasons.add(why);
    else reasons.delete(why);
    if (reasons.size) holds.current.set(id, reasons);
    else holds.current.delete(id);
    holdToast(id, reasons.size > 0);
  };
  const close = (id: string, card: Element | null) => {
    dismiss(id);
    // Focus was on the toast: hand it to the open sheet or the page rather than leave it nowhere once the toast has gone.
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !card?.contains(active)) return;
      const sheet = [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].at(-1);
      (sheet ?? document.getElementById('main'))?.focus({ preventScroll: true });
    });
  };
  // F8 (the usual key for this) jumps to the latest notification and its buttons.
  const list = useRef<HTMLDivElement>(null);
  useHotkeys({
    f8: () => {
      const cards = list.current?.querySelectorAll<HTMLElement>('[role="status"]');
      cards?.[cards.length - 1]?.querySelector<HTMLElement>('button')?.focus();
    },
  });
  return createPortal(
    <div
      ref={list}
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+10px)] z-[100] flex flex-col items-center gap-2 px-3 lg:top-auto lg:right-[var(--toast-right,24px)] lg:bottom-[var(--toast-bottom,24px)] lg:left-auto lg:items-end"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = toneIcon[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', damping: 30, stiffness: 420 }}
              className="pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-2xl border border-line bg-surface/95 p-3.5 pr-2 shadow-pop backdrop-blur-xl"
              role="status"
              onPointerEnter={() => hold(t.id, 'pointer', true)}
              onPointerLeave={() => hold(t.id, 'pointer', false)}
              onFocus={() => hold(t.id, 'focus', true)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hold(t.id, 'focus', false);
              }}
            >
              <Icon size={19} className={cn('mt-0.5 shrink-0', toneColor[t.tone])} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-fg">{t.title}</p>
                {t.description && <p className="mt-0.5 text-[13px] leading-snug text-fg-muted">{t.description}</p>}
              </div>
              {t.action && (
                <button
                  type="button"
                  onClick={(e) => {
                    t.action!.onClick();
                    close(t.id, e.currentTarget.parentElement);
                  }}
                  className="shrink-0 rounded-lg px-2.5 py-1 text-[13px] font-semibold text-accent-ink hover:bg-accent-soft"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss"
                onClick={(e) => close(t.id, e.currentTarget.parentElement)}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-fg-faint hover:bg-surface-2 hover:text-fg"
              >
                <X size={15} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

/** Renders the promise-based confirm dialog. Mount once. */
export function ConfirmHost() {
  const c = useUI((s) => s.confirm);
  return (
    <Sheet
      open={!!c}
      onClose={() => c?.resolve(false)}
      title={c?.title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => c?.resolve(false)}>
            {c?.cancelLabel ?? 'Cancel'}
          </Button>
          <Button variant={c?.danger ? 'danger' : 'primary'} onClick={() => c?.resolve(true)} data-autofocus>
            {c?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      {c?.message && <p className="text-[14.5px] leading-relaxed text-fg-muted">{c.message}</p>}
    </Sheet>
  );
}

/** Renders the promise-based text prompt. Mount once. */
export function PromptHost() {
  const p = useUI((s) => s.prompt);
  const [value, setValue] = useState('');
  useEffect(() => {
    if (p) setValue(p.initialValue ?? '');
  }, [p]);
  const submit = () => {
    if (!p) return;
    const v = value.trim();
    p.resolve(v ? v : null);
  };
  return (
    <Sheet
      open={!!p}
      onClose={() => p?.resolve(null)}
      title={p?.title}
      description={p?.message}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => p?.resolve(null)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={!value.trim()}>
            {p?.confirmLabel ?? 'Save'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="pt-1"
      >
        <Input
          aria-label={p?.label ?? p?.title}
          placeholder={p?.placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          data-autofocus
          autoFocus
          enterKeyHint="done"
        />
      </form>
    </Sheet>
  );
}
