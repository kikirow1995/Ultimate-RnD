import { useCallback, useEffect, useState } from 'react';
import { markDocOpened, updateDoc } from '@/db/repo';
import { throttle } from '@/lib/utils';
import type { ID } from '@/types';
import { offsetForFraction, shouldOfferContinue, shouldSaveProgress } from '../logic/reading';
import { scrollBehavior } from '../lib/dom';
import { onScrollFraction } from './scrollProgress';

const SAVE_EVERY_MS = 2000;
/** Scrolling done by the app itself (scroll restoration on open) settles within this time. */
const SETTLE_MS = 600;
const OFFER_FOR_MS = 20_000;

/**
 * Remembers how far the reader got (Doc.readProgress, saved without touching updatedAt) and
 * offers to jump back there when a half-read document is opened at the top.
 */
export function useReadingPosition(docId: ID, saved: number | undefined) {
  // The position when the page opened; later saves must not change what we offer.
  const [initial] = useState(saved);
  const [offer, setOffer] = useState<number | null>(null);

  useEffect(() => {
    void markDocOpened(docId).catch(() => {});
  }, [docId]);

  // Persist the position once the reader actually scrolls.
  useEffect(() => {
    let last = initial;
    let startY: number | null = null;
    const save = throttle((fraction: number) => {
      if (!shouldSaveProgress(last, fraction)) return;
      last = fraction >= 0.99 ? 1 : fraction;
      void updateDoc(docId, { readProgress: last }, { touch: false }).catch(() => {});
    }, SAVE_EVERY_MS);
    const arm = window.setTimeout(() => (startY = window.scrollY), SETTLE_MS);
    let moved = false;
    const stop = onScrollFraction((fraction) => {
      if (startY === null) return;
      if (!moved && Math.abs(window.scrollY - startY) < 48) return;
      moved = true;
      save(fraction);
    });
    const flush = () => save.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.clearTimeout(arm);
      stop();
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [docId, initial]);

  // Offer to continue when the page opened at the top of a half-read document.
  useEffect(() => {
    if (!shouldOfferContinue(initial)) return;
    const t = window.setTimeout(() => {
      if (window.scrollY < 120) setOffer(initial);
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [initial]);

  // …and take the offer away once they start reading from the top, or after a while.
  useEffect(() => {
    if (offer === null) return;
    const t = window.setTimeout(() => setOffer(null), OFFER_FOR_MS);
    const stop = onScrollFraction(() => {
      if (window.scrollY > 640) setOffer(null);
    });
    return () => {
      window.clearTimeout(t);
      stop();
    };
  }, [offer]);

  const resume = useCallback(() => {
    if (offer === null) return;
    setOffer(null);
    const el = document.documentElement;
    window.scrollTo({ top: offsetForFraction(offer, el.scrollHeight, window.innerHeight), behavior: scrollBehavior() });
  }, [offer]);

  const dismiss = useCallback(() => setOffer(null), []);

  return { offer, resume, dismiss };
}
