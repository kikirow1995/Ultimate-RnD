/** Small DOM helpers for the document page. */
import { toast } from '@/stores/ui';

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true');

export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');

/** Touch-first screens get sheets instead of hover cards. */
export const isTouchLike = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(hover: none), (pointer: coarse)').matches || window.innerWidth < 640);

/**
 * Scroll an element into view without touching the URL (hash routing owns it), move focus
 * there for keyboard and screen-reader users, and optionally flash it.
 */
export function scrollToElement(id: string, opts: { flash?: boolean; block?: ScrollLogicalPosition } = {}): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ behavior: scrollBehavior(), block: opts.block ?? 'start' });
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  if (opts.flash) {
    el.classList.remove('doc-flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('doc-flash');
    window.setTimeout(() => el.classList.remove('doc-flash'), 1900);
  }
  return true;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Copy and confirm with a toast. */
export async function copyWithToast(text: string, title: string, description?: string): Promise<void> {
  const ok = await copyText(text);
  toast(
    ok
      ? { title, description, tone: 'success' }
      : { title: "Couldn't copy", description: 'Your browser blocked the clipboard. Try again.', tone: 'danger' },
  );
}

/** True when a modal dialog (sheet, confirm, prompt) or a menu is open, so page shortcuts stay quiet. */
export const modalOpen = (): boolean => !!document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]');
