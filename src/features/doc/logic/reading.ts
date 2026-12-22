/** Reading position maths: progress, where to resume, time left. */
import { clamp } from '@/lib/utils';

/** How far down the page the reader is, 0..1. A page that fits the screen counts as read. */
export function scrollFraction(scrollY: number, scrollHeight: number, viewportHeight: number): number {
  const room = scrollHeight - viewportHeight;
  if (room <= 4) return scrollHeight > 0 ? 1 : 0;
  return clamp(scrollY / room, 0, 1);
}

/** The scroll offset for a saved fraction. */
export function offsetForFraction(fraction: number, scrollHeight: number, viewportHeight: number): number {
  return Math.round(clamp(fraction, 0, 1) * Math.max(0, scrollHeight - viewportHeight));
}

/** Offer "Continue where you left off" when the reader stopped somewhere in the middle. */
export function shouldOfferContinue(saved: number | undefined): saved is number {
  return typeof saved === 'number' && Number.isFinite(saved) && saved >= 0.06 && saved <= 0.95;
}

/** Minutes left at this point (never below 1 until the end). */
export function minutesLeft(readingMinutes: number | undefined, fraction: number): number {
  const total = Math.max(1, readingMinutes ?? 1);
  if (fraction >= 0.98) return 0;
  return Math.max(1, Math.ceil(total * (1 - clamp(fraction, 0, 1))));
}

/** Only persist meaningful moves (and always the very end). */
export function shouldSaveProgress(previous: number | undefined, next: number): boolean {
  if (previous === undefined) return true;
  if (next >= 0.99 && previous < 0.99) return true;
  return Math.abs(next - previous) >= 0.01;
}

/** "+120 words", "−340 words", "Same length". */
export function formatWordDelta(before: number, after: number): string {
  const d = after - before;
  if (d === 0) return 'Same length';
  const n = Math.abs(d).toLocaleString('en-GB');
  return `${d > 0 ? '+' : '−'}${n} ${Math.abs(d) === 1 ? 'word' : 'words'}`;
}
