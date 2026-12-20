import type { Entry } from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import { COMMENT_LIMIT } from '@libs/chess-study-client-ts/study-notes';

export const branch = (...actions: string[]): Entry => ({
  position: START,
  actions,
  result: 'branch',
});
export const note = (comment: string, ...nags: number[]) => ({ comment, nags });

export const notation = (move: { san: string }) => move.san;

export function compactGame() {
  const position = START.replace(/1$/, '1000000000000000');
  const suffix =
    ' $250 $251 $252 $253 $254 $255 {' + 'a'.repeat(COMMENT_LIMIT) + '}';
  const text = Array.from({ length: 16 }, () =>
    ['Nf3', 'Nf6', 'Ng1', 'Ng8'].map((san) => san + suffix).join(' ')
  ).join(' ');
  const source = '[SetUp "1"]\n[FEN "' + position + '"]\n\n' + text + ' *';
  return { position, source };
}
