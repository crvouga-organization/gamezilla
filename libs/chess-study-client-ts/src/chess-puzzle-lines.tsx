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

const EXPLAINS_THE_MISS: ReadonlySet<PuzzleCommentary['kind']> = new Set([
  'hanging piece',
  'knight fork',
]);

function whyBetter(line: PuzzleCommentary, solution: SolutionMove): string {
  if (EXPLAINS_THE_MISS.has(line.kind)) return line.text;
  const purpose = purposeOf(
    meritsOf({ before: solution.position, uci: solution.action })
  );
  if (purpose !== '') return purpose;
  return solution.continues ? t`The rest of the line shows why.` : '';
}

export function tellBetterMove(
  line: PuzzleCommentary,
  solution: SolutionMove
): PuzzleCommentary {
  if (line.kind === 'unavailable' || line.purpose !== 'wrong') return line;
  const san = playedOn(solution.position, solution.action)?.move.san;
  if (san === undefined) return line;
  const said = [
    t`${san} was better.`,
    whyBetter(line, solution),
    t`Another try is unrated.`,
  ];
  return { ...line, text: said.filter((words) => words !== '').join(' ') };
}
