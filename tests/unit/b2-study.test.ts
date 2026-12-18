import { describe, expect, it } from 'vitest';
import { deckReducer, deckSummary, initDeck, isDone, shuffled, type DeckState } from '@/doc/blocks/parts/deck';
import { initQuiz, optionLetter, quizReducer, quizScore, quizVerdict, type QuizQuestion } from '@/doc/blocks/parts/quiz';

/** Deterministic "random" numbers for shuffles. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const run = (s: DeckState, ...actions: Parameters<typeof deckReducer>[1][]) => actions.reduce(deckReducer, s);

describe('flashcard deck', () => {
  it('starts at the first card, question side up', () => {
    const s = initDeck(4);
    expect(s).toMatchObject({ count: 4, order: [0, 1, 2, 3], pos: 0, flipped: false, shuffled: false });
    expect(isDone(s)).toBe(false);
  });

  it('flips and moves, staying inside the deck', () => {
    let s = run(initDeck(3), { type: 'flip' });
    expect(s.flipped).toBe(true);
    s = run(s, { type: 'go', delta: 1 });
    expect(s).toMatchObject({ pos: 1, flipped: false, dir: 1 });
    s = run(s, { type: 'go', delta: 1 }, { type: 'go', delta: 1 });
    expect(s.pos).toBe(2);
    s = run(s, { type: 'go', delta: -1 });
    expect(s).toMatchObject({ pos: 1, dir: -1 });
    expect(run(initDeck(3), { type: 'go', delta: -1 }).pos).toBe(0);
    expect(run(initDeck(3), { type: 'goto', pos: 9 }).pos).toBe(2);
  });

  it('marking moves to the next unmarked card and finishes the round', () => {
    let s = run(initDeck(3), { type: 'flip' }, { type: 'mark', mark: 'know' });
    expect(s).toMatchObject({ pos: 1, flipped: false });
    s = run(s, { type: 'go', delta: 1 }, { type: 'mark', mark: 'again' });
    // Card 2 marked; the only unmarked card left is card 1 (wraps around).
    expect(s.pos).toBe(1);
    s = run(s, { type: 'mark', mark: 'know' });
    expect(isDone(s)).toBe(true);
    expect(deckSummary(s)).toEqual({ total: 3, known: 2, again: 1 });
  });

  it('practises only the cards marked again, then starts over with every card', () => {
    let s = run(initDeck(4), { type: 'mark', mark: 'again' }, { type: 'mark', mark: 'know' }, { type: 'mark', mark: 'again' }, { type: 'mark', mark: 'know' });
    expect(isDone(s)).toBe(true);
    s = run(s, { type: 'practise' });
    expect(s.order).toEqual([0, 2]);
    expect(s.pos).toBe(0);
    expect(isDone(s)).toBe(false);
    expect(deckSummary(s)).toEqual({ total: 2, known: 0, again: 0 });
    s = run(s, { type: 'mark', mark: 'know' }, { type: 'mark', mark: 'know' });
    expect(deckSummary(s)).toEqual({ total: 2, known: 2, again: 0 });
    // Nothing left to practise: no change.
    expect(run(s, { type: 'practise' })).toBe(s);
    s = run(s, { type: 'restart' });
    expect(s).toMatchObject({ order: [0, 1, 2, 3], marks: {}, pos: 0 });
  });

  it('shuffles with Fisher-Yates and unshuffles back to the written order', () => {
    expect(shuffled([0, 1, 2, 3], seq(0, 0, 0))).toEqual([1, 2, 3, 0]);
    // A shuffle that would change nothing is tried again.
    expect(shuffled([0, 1], seq(0.99, 0.1))).toEqual([1, 0]);
    expect(shuffled([5])).toEqual([5]);
    let s = run(initDeck(4), { type: 'go', delta: 1 }, { type: 'shuffle', random: seq(0, 0, 0) });
    expect(s).toMatchObject({ shuffled: true, pos: 0, order: [1, 2, 3, 0] });
    s = run(s, { type: 'shuffle' });
    expect(s).toMatchObject({ shuffled: false, order: [0, 1, 2, 3] });
  });
});

const questions: QuizQuestion[] = [
  { q: 'One?', options: ['a', 'b', 'c'], answer: 1 },
  { q: 'Two?', options: ['a', 'b'], answer: 0, explanation: 'Because.' },
  { q: 'Three?', options: ['a', 'b', 'c', 'd'], answer: 3 },
];

describe('quiz', () => {
  it('locks a question once answered and only moves on after an answer', () => {
    let s = initQuiz(3);
    expect(quizReducer(s, { type: 'next' })).toBe(s);
    s = quizReducer(s, { type: 'answer', choice: 2 });
    expect(s.answers).toEqual([2, null, null]);
    // A second choice is ignored.
    expect(quizReducer(s, { type: 'answer', choice: 1 })).toBe(s);
    s = quizReducer(s, { type: 'next' });
    expect(s.pos).toBe(1);
  });

  it('keeps a running score and finishes after the last question', () => {
    let s = initQuiz(3);
    s = quizReducer(s, { type: 'answer', choice: 1 });
    expect(quizScore(s.answers, questions)).toEqual({ correct: 1, answered: 1, total: 3 });
    s = quizReducer(quizReducer(s, { type: 'next' }), { type: 'answer', choice: 1 });
    expect(quizScore(s.answers, questions)).toEqual({ correct: 1, answered: 2, total: 3 });
    s = quizReducer(quizReducer(s, { type: 'next' }), { type: 'answer', choice: 3 });
    s = quizReducer(s, { type: 'next' });
    expect(s.finished).toBe(true);
    expect(quizScore(s.answers, questions)).toEqual({ correct: 2, answered: 3, total: 3 });
    expect(quizReducer(s, { type: 'answer', choice: 0 })).toBe(s);
    expect(quizReducer(s, { type: 'restart' })).toEqual(initQuiz(3));
  });

  it('labels options and words the result honestly', () => {
    expect([0, 1, 5].map(optionLetter)).toEqual(['A', 'B', 'F']);
    expect(quizVerdict(3, 3)).toBe('Perfect score.');
    expect(quizVerdict(3, 4)).toBe('Nicely done.');
    expect(quizVerdict(2, 3)).toMatch(/good start/i);
    expect(quizVerdict(0, 3)).toMatch(/another look/i);
    expect(quizVerdict(0, 0)).toBe('');
  });
});
