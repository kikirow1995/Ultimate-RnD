import { describe, expect, it } from 'vitest';
import {
  formatWordDelta,
  minutesLeft,
  offsetForFraction,
  scrollFraction,
  shouldOfferContinue,
  shouldSaveProgress,
} from '@/features/doc/logic/reading';
import { addTags, normalizeTag, removeTag } from '@/features/doc/logic/tags';
import { appendToNotes } from '@/features/doc/logic/notes';

describe('scrollFraction', () => {
  it('maps the scroll offset onto 0..1', () => {
    expect(scrollFraction(0, 3000, 1000)).toBe(0);
    expect(scrollFraction(1000, 3000, 1000)).toBe(0.5);
    expect(scrollFraction(2000, 3000, 1000)).toBe(1);
  });

  it('clamps overscroll (rubber banding) at both ends', () => {
    expect(scrollFraction(-60, 3000, 1000)).toBe(0);
    expect(scrollFraction(2100, 3000, 1000)).toBe(1);
  });

  it('counts a page that fits the screen as read', () => {
    expect(scrollFraction(0, 900, 1000)).toBe(1);
    expect(scrollFraction(0, 1003, 1000)).toBe(1);
    expect(scrollFraction(0, 0, 1000)).toBe(0);
  });
});

describe('offsetForFraction', () => {
  it('is the inverse of scrollFraction', () => {
    expect(offsetForFraction(0.5, 3000, 1000)).toBe(1000);
    expect(scrollFraction(offsetForFraction(0.37, 5000, 800), 5000, 800)).toBeCloseTo(0.37, 3);
  });

  it('stays on the page for bad input', () => {
    expect(offsetForFraction(1.7, 3000, 1000)).toBe(2000);
    expect(offsetForFraction(-1, 3000, 1000)).toBe(0);
    expect(offsetForFraction(0.5, 500, 1000)).toBe(0);
  });
});

describe('shouldOfferContinue', () => {
  it('offers to continue only from somewhere in the middle', () => {
    expect(shouldOfferContinue(0.46)).toBe(true);
    expect(shouldOfferContinue(0.06)).toBe(true);
    expect(shouldOfferContinue(0.95)).toBe(true);
  });

  it('stays quiet at the very top, at the end, and for missing or broken values', () => {
    expect(shouldOfferContinue(undefined)).toBe(false);
    expect(shouldOfferContinue(0.02)).toBe(false);
    expect(shouldOfferContinue(0.99)).toBe(false);
    expect(shouldOfferContinue(Number.NaN)).toBe(false);
  });
});

describe('minutesLeft', () => {
  it('scales the reading time by what is left, rounding up', () => {
    expect(minutesLeft(10, 0)).toBe(10);
    expect(minutesLeft(10, 0.55)).toBe(5);
    expect(minutesLeft(10, 0.9)).toBe(1);
  });

  it('never says 0 until the end, and is 0 at the end', () => {
    expect(minutesLeft(10, 0.97)).toBe(1);
    expect(minutesLeft(10, 0.98)).toBe(0);
  });

  it('copes with a missing reading time', () => {
    expect(minutesLeft(undefined, 0.2)).toBe(1);
    expect(minutesLeft(0, 0)).toBe(1);
  });
});

describe('shouldSaveProgress', () => {
  it('always saves the first position', () => {
    expect(shouldSaveProgress(undefined, 0)).toBe(true);
  });

  it('skips tiny moves and saves real ones', () => {
    expect(shouldSaveProgress(0.4, 0.405)).toBe(false);
    expect(shouldSaveProgress(0.4, 0.42)).toBe(true);
    expect(shouldSaveProgress(0.4, 0.3)).toBe(true);
  });

  it('always saves reaching the end', () => {
    expect(shouldSaveProgress(0.985, 0.99)).toBe(true);
    expect(shouldSaveProgress(0.99, 0.995)).toBe(false);
  });
});

describe('formatWordDelta', () => {
  it('describes growth, shrinkage and no change', () => {
    expect(formatWordDelta(1000, 1120)).toBe('+120 words');
    expect(formatWordDelta(2400, 1060)).toBe('−1,340 words');
    expect(formatWordDelta(10, 11)).toBe('+1 word');
    expect(formatWordDelta(500, 500)).toBe('Same length');
  });
});

describe('tags', () => {
  it('normalises like the library does', () => {
    expect(normalizeTag('  #Machine   Learning ')).toBe('machine learning');
    expect(normalizeTag('##AI')).toBe('ai');
    expect(normalizeTag('#')).toBe('');
    expect(normalizeTag('x'.repeat(60))).toHaveLength(40);
  });

  it('adds comma-separated tags once each, keeping order', () => {
    expect(addTags(['finance'], 'Investing, #finance, maths, investing')).toEqual(['finance', 'investing', 'maths']);
    expect(addTags([], ' , ,# ')).toEqual([]);
  });

  it('removes a tag without touching the input', () => {
    const tags = ['a', 'b', 'c'];
    expect(removeTag(tags, 'b')).toEqual(['a', 'c']);
    expect(tags).toEqual(['a', 'b', 'c']);
  });
});

describe('appendToNotes', () => {
  it('starts empty notes with the question and answer', () => {
    expect(appendToNotes(undefined, 'The answer.', 'What is it?')).toBe('**Q: What is it?**\n\nThe answer.\n');
  });

  it('separates a new entry from earlier notes with a rule', () => {
    expect(appendToNotes('My notes\n\n', '  Second answer  ')).toBe('My notes\n\n---\n\nSecond answer\n');
  });

  it('flattens a multi-line question', () => {
    expect(appendToNotes('', 'A', 'Line one\n  line two')).toBe('**Q: Line one line two**\n\nA\n');
  });
});
