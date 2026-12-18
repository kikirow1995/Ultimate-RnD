/** Small DOM helpers shared by the renderer's components. */
import { toast } from '@/stores/ui';

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true');

/** Touch-first devices get sheets instead of hover cards. */
export const isTouchLike = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(hover: none), (pointer: coarse)').matches || window.innerWidth < 640);

/**
 * Scroll to an element by id without touching the URL hash (the app uses hash routing),
 * move focus there for keyboard and screen-reader users, and briefly highlight it.
 */
export function scrollToId(id: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  el.removeAttribute('data-flash');
  void el.offsetWidth; // restart the highlight animation
  el.setAttribute('data-flash', '');
  window.setTimeout(() => el.removeAttribute('data-flash'), 1600);
  return true;
}

/** Copy text, with a fallback for browsers without the async clipboard API. */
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
export async function copyWithToast(text: string, title: string): Promise<void> {
  const ok = await copyText(text);
  toast(ok ? { title, tone: 'success' } : { title: 'Could not copy', description: 'Your browser blocked the clipboard. Try again.', tone: 'danger' });
}
