/** Quiz state: one question at a time; a choice locks the question; results at the end. */
import type { QuizSpec } from '../../spec';

export type QuizQuestion = QuizSpec['questions'][number];

export interface QuizState {
  pos: number;
  /** The chosen option per question (null until answered). */
  answers: (number | null)[];
  finished: boolean;
}

export type QuizAction = { type: 'answer'; choice: number } | { type: 'next' } | { type: 'restart' };

export const initQuiz = (count: number): QuizState => ({ pos: 0, answers: Array<number | null>(count).fill(null), finished: false });

export function quizReducer(s: QuizState, a: QuizAction): QuizState {
  switch (a.type) {
    case 'answer': {
      // Choosing locks the question: later choices are ignored.
      if (s.finished || s.answers[s.pos] !== null || a.choice < 0) return s;
      const answers = [...s.answers];
      answers[s.pos] = a.choice;
      return { ...s, answers };
    }
    case 'next':
      if (s.answers[s.pos] === null) return s;
      return s.pos >= s.answers.length - 1 ? { ...s, finished: true } : { ...s, pos: s.pos + 1 };
    case 'restart':
      return initQuiz(s.answers.length);
  }
}

export function quizScore(answers: readonly (number | null)[], questions: readonly QuizQuestion[]) {
  let correct = 0;
  let answered = 0;
  questions.forEach((q, i) => {
    const a = answers[i];
    if (a === null || a === undefined) return;
    answered++;
    if (a === q.answer) correct++;
  });
  return { correct, answered, total: questions.length };
}

/** A short, honest line for the results screen. */
export function quizVerdict(correct: number, total: number): string {
  if (total === 0) return '';
  const share = correct / total;
  if (share === 1) return 'Perfect score.';
  if (share >= 0.75) return 'Nicely done.';
  if (share >= 0.5) return 'A good start. Review the ones you missed.';
  return 'Worth another look. The explanations below will help.';
}

export const optionLetter = (i: number) => String.fromCharCode(65 + i);
