import type { PuzzleCommentary } from '@libs/chess-puzzle-shared-ts/puzzle-commentary';
import { t } from '@lingui/core/macro';
import { playedOn } from '@pkgs/chess-companion-shared-ts/board-view';
import {
  type MoveFact,
  meritsOf,
} from '@pkgs/chess-companion-shared-ts/move-facts';
import {
  firstTold,
  purposeOf,
  quietIdea,
  tacticIdea,
} from './chess-move-words';

export type SolutionMove = {
  readonly position: string;
  readonly action: string;
  readonly continues: boolean;
};

function mateIdea(fact: MoveFact): string | null {
  return fact.kind === 'mates'
    ? t`Checkmate is on the board. Can you spot it?`
    : null;
}

export function puzzleIdea({
  position,
  action,
}: Pick<SolutionMove, 'position' | 'action'>): string | null {
  const played = playedOn(position, action);
  if (played === null) return null;
  const merits = meritsOf({ before: position, uci: action });
  return (
    firstTold(merits, mateIdea) ??
    firstTold(merits, tacticIdea) ??
    firstTold(merits, quietIdea) ??
    (played.move.captured === undefined
      ? t`No check and no capture this time. Look for a quiet move.`
      : t`Look at your captures first.`)
  );
}

const EXPLAINS_THE_MISS = new Set<PuzzleCommentary['kind']>([
  'hanging piece',
  'knight fork',
]);

const LONGEST_MESSAGE = 130;

function whyBetter(miss: string, solution: SolutionMove): string {
  const purpose = purposeOf(
    meritsOf({ before: solution.position, uci: solution.action })
  );
  if (purpose !== '') return purpose;
  return solution.continues && miss === ''
    ? t`The rest of the line shows why.`
    : '';
}

function joined(sentences: readonly string[]): string {
  return sentences.filter((words) => words !== '').join(' ');
}

export function tellBetterMove(
  line: PuzzleCommentary,
  solution: SolutionMove
): PuzzleCommentary {
  if (line.kind === 'unavailable' || line.purpose !== 'wrong') return line;
  const san = playedOn(solution.position, solution.action)?.move.san;
  if (san === undefined) return line;
  const miss = EXPLAINS_THE_MISS.has(line.kind) ? line.text : '';
  const better = t`${san} was better.`;
  const again = t`Another try is unrated.`;
  const full = joined([miss, better, whyBetter(miss, solution), again]);
  return {
    ...line,
    text:
      full.length <= LONGEST_MESSAGE ? full : joined([miss, better, again]),
  };
}
