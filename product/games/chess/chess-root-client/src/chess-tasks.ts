import { openActor } from '@platform/async-shared/actor';
import type {
  CompanionTasks,
  MoveVerdict,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type {
  ChessReviewMove,
  ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import {
  chessComputation,
  type Result,
  type Search,
} from './chess-computation';
import { describeChessHint } from './chess-hints';

function remote() {
  try {
    const actor = openActor(chessComputation);
    if (actor.remote) return actor;
    actor.stop();
  } catch {
    // Hosts without worker support keep the incremental reviewer.
  }
  return null;
}

function run(
  request: Search,
  finish: (result: Result | null) => void,
  onEvent?: (event: ChessVerdict) => void
) {
  const actor = remote();
  if (!actor) return null;
  let active = true;
  const stop = () => {
    active = false;
    actor.stop();
  };
  const complete = (result: Result | null) => {
    if (!active) return;
    stop();
    finish(result);
  };
  void actor
    .ask(request, onEvent ? { onEvent } : {})
    .then(complete, () => complete(null));
  return stop;
}

export function chessTasks(
  convert: (moves: ReviewRequest['moves']) => ChessReviewMove[],
  describe: (
    request: ReviewRequest,
    moves: readonly ChessReviewMove[]
  ) => (verdict: ChessVerdict) => MoveVerdict
): CompanionTasks {
  return {
    review(request, emit, done) {
      const moves = convert(request.moves);
      const from = request.from ?? 0;
      const format = describe(request, moves);
      let count = 0;
      return run(
        { kind: 'review', moves, from, quick: request.quick === true },
        (result) =>
          done(
            result?.kind === 'review' &&
              result.count === count &&
              count + from === request.moves.length
          ),
        (verdict) => {
          count++;
          emit(format(verdict));
        }
      );
    },
    suggest(position, done) {
      return run({ kind: 'hint', position }, (result) =>
        done(
          result?.kind === 'hint'
            ? describeChessHint(position, result.suggestion)
            : null
        )
      );
    },
    reply(position, strength, random, done) {
      if (strength === 'easy') return null;
      return run({ kind: 'reply', position, strength }, (result) => {
        const choice = result?.kind === 'reply' ? result.choice : null;
        done(
          choice && choice.alternative !== null && random() < 0.3
            ? choice.alternative
            : (choice?.best ?? null)
        );
      });
    },
  };
}
