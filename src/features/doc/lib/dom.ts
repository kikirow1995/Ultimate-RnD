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
  const block = opts.block ?? 'start';
  el.scrollIntoView({ behavior: scrollBehavior(), block });
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  if (opts.flash) flashElement(el);
  settleOn(el, block);
  return true;
}

/** Anything the reader does that means "I'm scrolling myself now". */
const TAKE_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * A smooth scroll aims at where the target was when it started. Blocks on the way can still
 * change size (a diagram renders as it scrolls past), leaving the target off by that much,
 * even under the top bar. Once the page has stopped (and once more a moment later, for
 * blocks that finish just after), put the target where it was meant to be, unless the
 * reader has taken over.
 */
function settleOn(el: HTMLElement, block: ScrollLogicalPosition): void {
  let stop = false;
  const takeOver = () => (stop = true);
  TAKE_OVER.forEach((t) => window.addEventListener(t, takeOver, { capture: true, passive: true }));
  const finish = () => TAKE_OVER.forEach((t) => window.removeEventListener(t, takeOver, { capture: true }));
  const realign = () => {
    if (!stop && el.isConnected) el.scrollIntoView({ behavior: 'auto', block });
  };

  const startY = window.scrollY;
  let lastY = startY;
  let still = 0;
  let frames = 0;
  const tick = () => {
    if (stop || !el.isConnected) return finish();
    const y = window.scrollY;
    still = y === lastY ? still + 1 : 0;
    lastY = y;
    frames++;
    const moved = y !== startY;
    // Done when the scroll has run and come to rest, or never started (already there).
    if ((moved && still >= 8) || (!moved && frames >= 45) || frames > 600) {
      realign();
      window.setTimeout(() => {
        realign();
        finish();
      }, 450);
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Briefly highlight an element (or the element with this id). */
export function flashElement(target: string | HTMLElement): void {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el) return;
  el.classList.remove('doc-flash');
  void el.offsetWidth; // restart the animation
  el.classList.add('doc-flash');
  window.setTimeout(() => el.classList.remove('doc-flash'), 1900);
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
