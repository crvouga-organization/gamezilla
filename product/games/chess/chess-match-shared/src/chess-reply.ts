import { openRemoteActor, prepareActor } from '@platform/actor-shared/actor';
import type { CompanionTasks } from '@platform/turn-game-shared/game-companion';
import type { ChessVerdict } from '@product/chess-companion-shared/game-review';
import { chessContract, type Result, type Search } from './chess-computation';

export function prepareChessTask() {
  prepareActor(chessContract.name);
}

export function runChessTask(
  request: Search,
  finish: (result: Result | null) => void,
  onEvent?: (event: ChessVerdict) => void
) {
  const actor = openRemoteActor(chessContract);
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

export const chessReply: CompanionTasks['reply'] = (
  position,
  strength,
  random,
  done
) => {
  if (strength === 'easy') return null;
  return runChessTask({ kind: 'reply', position, strength }, (result) => {
    const choice = result?.kind === 'reply' ? result.choice : null;
    done(
      choice && choice.alternative !== null && random() < 0.3
        ? choice.alternative
        : (choice?.best ?? null)
    );
  });
};
