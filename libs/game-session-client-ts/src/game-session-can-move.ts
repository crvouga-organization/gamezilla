import { gameSessionPlayingSide } from '@libs/game-session-shared-ts/game-session-state';
import type { GameSessionFrameModel } from './use-game-session-screen';

export function gameSessionCanMove(
  model: GameSessionFrameModel,
  review: { readonly live: () => boolean }
): boolean {
  const game = model.current();
  const side = model.mySide();
  return (
    review.live() &&
    game?.status === 'active' &&
    side !== null &&
    !game.standIns.includes(side) &&
    (game.awaiting.length > 0
      ? game.awaiting.includes(side)
      : gameSessionPlayingSide(game, model.myId()) === game.turn) &&
    model.canPlay() &&
    !model.submitting() &&
    (model.canSubmit() || model.movesWait())
  );
}
