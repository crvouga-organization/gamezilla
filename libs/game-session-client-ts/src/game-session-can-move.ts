import {
  gameSessionAwaitingSetup,
  gameSessionPlayingSide,
} from '@libs/game-session-shared-ts/game-session-state';
import type { GameSessionFrameModel } from './use-game-session-screen';

function canPlayLive(model: GameSessionFrameModel): boolean {
  return (
    model.canPlay() &&
    !model.submitting() &&
    (model.canSubmit() || model.movesWait())
  );
}

export function livePlayerSide(
  model: GameSessionFrameModel,
  review: { readonly live: () => boolean }
) {
  const game = model.current();
  const side = model.mySide();
  if (
    !review.live() ||
    game?.status !== 'active' ||
    gameSessionAwaitingSetup(game) ||
    side === null ||
    game.standIns.includes(side) ||
    !canPlayLive(model)
  )
    return null;
  return game.awaiting.length === 0 && game[game.turn].kind === 'local'
    ? gameSessionPlayingSide(game, model.myId())
    : side;
}

export function gameSessionCanMove(
  model: GameSessionFrameModel,
  review: { readonly live: () => boolean }
): boolean {
  const game = model.current();
  const side = livePlayerSide(model, review);
  return (
    game != null &&
    side !== null &&
    (game.awaiting.length > 0
      ? game.awaiting.includes(side)
      : side === game.turn)
  );
}
