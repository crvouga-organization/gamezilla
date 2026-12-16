import { gameSessionPositionAt } from '@libs/game-session-shared-ts/game-session-position';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';

export type GameSessionReview = ReturnType<typeof useGameSessionReview>;

type ReviewModel = Pick<GameSessionScreenModel, 'current' | 'games'>;

function sessionMoveCount(game: GameSession | null | undefined): number {
  if (!game) return 0;
  return (game.milestones?.length ?? 0) > 0
    ? (game.milestones?.length ?? 0)
    : game.moves.length;
}

function chosenReviewGame(model: ReviewModel, selection: string) {
  if (selection === 'live') return model.current();
  return (
    model.games().history.find((entry) => entry.id === selection) ??
    model.current()
  );
}

function sessionActionAt(
  chosen: GameSession | null | undefined,
  ply: number
): string | null {
  const index = ply - 1;
  return (
    chosen?.milestones?.[index]?.position ?? chosen?.moves[index]?.uci ?? null
  );
}

export function useGameSessionReview(model: ReviewModel) {
  const rules = useTurnGames();
  const [selection, setSelection] = createSignal('live');
  const [ply, setPly] = createSignal<number | null>(null);
  const [error, setError] = createSignal('');
  const game = createMemo(() => chosenReviewGame(model, selection()));
  const displayedPly = createMemo(() => ply() ?? sessionMoveCount(game()));
  const fen = createMemo(() => {
    const chosen = game();
    return chosen === null
      ? ''
      : (gameSessionPositionAt(chosen, displayedPly(), rules) ?? chosen.fen);
  });
  const lastAction = createMemo(() => sessionActionAt(game(), displayedPly()));
  const [reviewing, setReviewing] = createSignal(false);
  const live = createMemo(
    () =>
      !reviewing() &&
      selection() === 'live' &&
      (ply() === null || ply() === sessionMoveCount(model.current()))
  );
  const seek = (value: number): void => {
    const chosen = game();
    if (
      chosen === null ||
      gameSessionPositionAt(chosen, value, rules) === null
    ) {
      setError('no such move');
      return;
    }
    setError('');
    setPly(value);
  };
  const select = (value: string): void => {
    setSelection(value);
    setPly(null);
    setError('');
  };
  return {
    game,
    reviewing,
    fen,
    lastAction,
    live,
    setReviewing,
    displayedPly,
    selection,
    error,
    seek,
    select,
    returnLive: () => select('live'),
  };
}
