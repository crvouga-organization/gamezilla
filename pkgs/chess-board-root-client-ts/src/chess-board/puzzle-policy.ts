import { isSquare } from '@pkgs/chess-board-core-shared-ts/geometry';
import {
  PUZZLE_HINT_LABEL,
  puzzleSolutionLabel,
} from '@pkgs/chess-board-core-shared-ts/puzzle-labels';
import type {
  BoardArrow,
  CellFeedback,
  Square,
} from '@pkgs/chess-board-core-shared-ts/types';
import { participantInk } from '@pkgs/ui-root-shared-ts/color-palette';

export type PuzzleGuidance = {
  readonly wrong: string | null;
  readonly hint: string | null;
  readonly solution: {
    readonly from: string | null;
    readonly to: string | null;
  } | null;
};

export type Recommendation = {
  readonly by: string;
  readonly from: string;
  readonly to: string;
  readonly contributors: readonly string[];
};

export const PUZZLE_SOLUTION_ARROW_ID = 'puzzle-solution';

function solutionArrows(
  solution: PuzzleGuidance['solution']
): readonly BoardArrow[] {
  if (
    !solution?.from ||
    !solution.to ||
    !isSquare(solution.from) ||
    !isSquare(solution.to)
  )
    return [];
  return [
    {
      from: solution.from,
      to: solution.to,
      id: PUZZLE_SOLUTION_ARROW_ID,
      thickness: 0.06,
      opacity: 0.8,
    },
  ];
}

export function puzzleBoardArrows(args: {
  solution: PuzzleGuidance['solution'];
  suggestions: readonly Recommendation[];
}): readonly BoardArrow[] {
  const contributors = args.suggestions[0]?.contributors;
  const solution = solutionArrows(args.solution);
  if (!contributors) return solution;
  const ink = participantInk(contributors);
  const moves = args.suggestions.flatMap(({ by, from, to }) =>
    isSquare(from) && isSquare(to)
      ? [{ from, to, id: 'rec:' + by, color: ink(by) }]
      : []
  );
  return [...solution, ...moves];
}

export function puzzleBoardFeedback(
  marks: Omit<PuzzleGuidance, 'solution'> &
    Partial<Pick<PuzzleGuidance, 'solution'>>
): Partial<Record<Square, CellFeedback>> {
  const feedback: Partial<Record<Square, CellFeedback>> = {};
  if (marks.wrong && isSquare(marks.wrong))
    feedback[marks.wrong] = { kind: 'cross' };
  if (marks.hint && isSquare(marks.hint))
    feedback[marks.hint] = {
      kind: 'dot',
      corner: 'center',
      shape: 'outline',
      label: PUZZLE_HINT_LABEL,
    };
  const { from, to } = marks.solution ?? { from: null, to: null };
  if (from && to && isSquare(from) && isSquare(to)) {
    feedback[from] = {
      kind: 'dot',
      shape: 'outline',
      label: puzzleSolutionLabel(from, to),
    };
    feedback[to] = {
      kind: 'dot',
      shape: 'outline',
      label: `Solution destination: ${to}`,
    };
  }
  return feedback;
}
