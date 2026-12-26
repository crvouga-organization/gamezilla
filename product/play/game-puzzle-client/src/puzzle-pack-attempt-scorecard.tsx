import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { PuzzleMoveTarget } from '@platform/turn-game-shared/game-puzzle-packs';
import type {
  ContentAttempt,
  ContentCompletion,
} from '@product/game-puzzle-shared/attempt-types';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';

export type AttemptScorecard = {
  readonly moves?: { readonly now: number; readonly best: number | null };
  readonly time: { readonly now: number | null; readonly best: number | null };
  readonly leastMoves?: number;
};

export function attemptScorecard(args: {
  readonly attempt: Pick<ContentAttempt, 'active_ms'>;
  readonly completion:
    | Pick<ContentCompletion, 'best_moves' | 'best_duration_ms'>
    | undefined;
  readonly target: PuzzleMoveTarget | null;
}): AttemptScorecard {
  const { attempt, completion, target } = args;
  return {
    ...(target === null
      ? {}
      : {
          moves: { now: target.moves, best: completion?.best_moves ?? null },
          leastMoves: target.optimalMoves,
        }),
    time: {
      now: completion === undefined ? null : (attempt.active_ms ?? null),
      best: completion?.best_duration_ms ?? null,
    },
  };
}

export function perfectSolve(
  target: PuzzleMoveTarget | null | undefined,
  hintsUsed: number
): boolean {
  return (
    target != null && hintsUsed === 0 && target.moves <= target.optimalMoves
  );
}

const UNKNOWN = '–';

function movesOf(moves: number | null): string {
  return moves === null ? UNKNOWN : String(moves);
}

function timeOf(ms: number | null): string {
  return ms === null ? UNKNOWN : formatPuzzleClock(ms);
}

/** The solve's figures. Every figure is there from the start, so none jumps. */
export function ScorecardFigures(props: {
  readonly scorecard: AttemptScorecard;
}): JSX.Element {
  const { t } = useLingui();
  const figures = () => {
    const { moves, time, leastMoves } = props.scorecard;
    return [
      ...(moves === undefined
        ? []
        : [
            {
              label: <Trans>Moves</Trans>,
              value: String(moves.now),
              detail: <Trans>Your best {movesOf(moves.best)}</Trans>,
            },
          ]),
      {
        label: <Trans>Time</Trans>,
        value: timeOf(time.now),
        detail: <Trans>Your best {timeOf(time.best)}</Trans>,
      },
      ...(leastMoves === undefined
        ? []
        : [
            {
              label: <Trans>Best possible</Trans>,
              value: String(leastMoves),
              detail: <Trans>Fewest moves</Trans>,
            },
          ]),
    ];
  };
  return (
    <Summary
      state="ready"
      label={t`Your solve`}
      testId="puzzle-scorecard"
      figures={figures()}
    />
  );
}
