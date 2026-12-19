import type { GameSessionFrameModel } from './use-game-session-screen';

export function livePlayerSide(
  model: GameSessionFrameModel,
  review: { readonly live: () => boolean }
) {
  const game = model.current();
  const side = model.mySide();
  return review.live() &&
    game?.status === 'active' &&
    side !== null &&
    !game.standIns.includes(side) &&
    model.canPlay() &&
    !model.submitting() &&
    (model.canSubmit() || model.movesWait())
    ? side
    : null;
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
