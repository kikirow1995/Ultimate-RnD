/**
 * Flashcard deck state: study order (optionally shuffled), position, which side is showing
 * and how the reader marked each card ("Know it" or "Again"). A pure reducer so the block
 * stays simple and the rules are unit-tested.
 */

export type Mark = 'know' | 'again';

export interface DeckState {
  /** Cards in the deck. */
  count: number;
  /** Card indexes in study order (all cards, or the ones being practised again). */
  order: number[];
  /** Position in `order`. */
  pos: number;
  flipped: boolean;
  marks: Partial<Record<number, Mark>>;
  shuffled: boolean;
  /** Direction of the last move (for the slide animation). */
  dir: 1 | -1;
}

export type DeckAction =
  | { type: 'flip' }
  | { type: 'go'; delta: 1 | -1 }
  | { type: 'goto'; pos: number }
  | { type: 'mark'; mark: Mark }
  | { type: 'shuffle'; random?: () => number }
  | { type: 'restart'; random?: () => number }
  | { type: 'practise' };

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Fisher-Yates shuffle of a copy; avoids returning the same order when it can. */
export function shuffled(items: readonly number[], random: () => number = Math.random): number[] {
  const out = [...items];
  for (let attempt = 0; attempt < 3; attempt++) {
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    if (out.length < 2 || out.some((v, i) => v !== items[i])) break;
  }
  return out;
}

export function initDeck(count: number): DeckState {
  return { count, order: range(count), pos: 0, flipped: false, marks: {}, shuffled: false, dir: 1 };
}

/** Every card in the current round has been marked. */
export const isDone = (s: DeckState) => s.order.length > 0 && s.order.every((i) => s.marks[i] !== undefined);

export function deckSummary(s: DeckState): { total: number; known: number; again: number } {
  const known = s.order.filter((i) => s.marks[i] === 'know').length;
  const again = s.order.filter((i) => s.marks[i] === 'again').length;
  return { total: s.order.length, known, again };
}

/** The next unmarked position after `pos` (wrapping), or -1 when every card is marked. */
function nextUnmarked(s: DeckState, from: number, marks: DeckState['marks']): number {
  const n = s.order.length;
  for (let k = 1; k <= n; k++) {
    const p = (from + k) % n;
    if (marks[s.order[p]] === undefined) return p;
  }
  return -1;
}

export function deckReducer(s: DeckState, a: DeckAction): DeckState {
  const last = s.order.length - 1;
  switch (a.type) {
    case 'flip':
      return { ...s, flipped: !s.flipped };
    case 'go': {
      const pos = Math.min(last, Math.max(0, s.pos + a.delta));
      return pos === s.pos ? s : { ...s, pos, flipped: false, dir: a.delta };
    }
    case 'goto': {
      const pos = Math.min(last, Math.max(0, a.pos));
      return pos === s.pos ? s : { ...s, pos, flipped: false, dir: pos > s.pos ? 1 : -1 };
    }
    case 'mark': {
      const card = s.order[s.pos];
      if (card === undefined) return s;
      const marks = { ...s.marks, [card]: a.mark };
      const next = nextUnmarked(s, s.pos, marks);
      return { ...s, marks, flipped: false, pos: next === -1 ? s.pos : next, dir: 1 };
    }
    case 'shuffle': {
      const on = !s.shuffled;
      const order = on ? shuffled(s.order, a.random) : [...s.order].sort((x, y) => x - y);
      return { ...s, order, shuffled: on, pos: 0, flipped: false, dir: 1 };
    }
    case 'restart': {
      const all = range(s.count);
      return { ...s, order: s.shuffled ? shuffled(all, a.random) : all, marks: {}, pos: 0, flipped: false, dir: 1 };
    }
    case 'practise': {
      const again = s.order.filter((i) => s.marks[i] === 'again');
      if (!again.length) return s;
      const marks = { ...s.marks };
      for (const i of again) delete marks[i];
      return { ...s, order: again, marks, pos: 0, flipped: false, dir: 1 };
    }
  }
}
