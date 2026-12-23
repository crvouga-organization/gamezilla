import { gameSessionPositionAt } from '@libs/game-session-shared-ts/game-session-position';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import { historyPublicLog, playedThrough } from './history-public-log';
import type { GameSessionScreenModel } from './use-game-session-screen';

export type GameSessionReview = ReturnType<typeof useGameSessionReview>;

type ReviewModel = Pick<GameSessionScreenModel, 'current' | 'games'>;

type ReviewPoint = Pick<GameSession, 'id' | 'moves'> & { ply: number };

function retainedPoint(game: GameSession | null, point?: ReviewPoint | null) {
  if (!point || !game || game.id !== point.id) return null;
  for (let index = 0; index < point.ply; index++) {
    if (game.moves[index]?.uci !== point.moves[index]?.uci)
      return { ...point, ply: index };
  }
  return point;
}

function useReviewedGame(model: ReviewModel, selection: () => string) {
  return createMemo(() =>
    selection() === 'live'
      ? model.current()
      : (model.games().history.find((g) => g.id === selection()) ??
        model.current())
  );
}

function useReviewPosition(
  game: () => ReturnType<ReviewModel['current']>,
  rules: ReturnType<typeof useTurnGames>
) {
  const [point, setPoint] = createSignal<ReviewPoint | null>((previous) =>
    retainedPoint(game(), previous)
  );
  const displayedPly = createMemo(
    () => point()?.ply ?? game()?.moves.length ?? 0
  );
  const fen = createMemo(() => {
    const chosen = game();
    return chosen === null
      ? ''
      : (gameSessionPositionAt(chosen, displayedPly(), rules) ?? chosen.fen);
  });
  return { point, setPoint, displayedPly, fen };
}

export function useGameSessionReview(model: ReviewModel) {
  const rules = useTurnGames();
  const [selection, setSelection] = createSignal('live');
  const [error, setError] = createSignal('');
  const game = useReviewedGame(model, selection);
  const { point, setPoint, displayedPly, fen } = useReviewPosition(game, rules);
  const [reviewing, setReviewing] = createSignal(false);
  const live = createMemo(
    () =>
      !reviewing() &&
      selection() === 'live' &&
      (point() === null || displayedPly() === model.current()?.moves.length)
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
    setPoint({ id: chosen.id, moves: chosen.moves, ply: value });
  };
  const select = (value: string): void => {
    setSelection(value);
    setPoint(null);
    setError('');
  };
  const moves = createMemo(() => recordedMoves(game(), rules));
  const lastAction = createMemo(
    () => game()?.moves[displayedPly() - 1]?.uci ?? null
  );
  return {
    game,
    playedMoves: () => playedThrough(moves() ?? [], displayedPly()),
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

function recordedMoves(
  chosen: ReturnType<ReviewModel['current']>,
  rules: ReturnType<typeof useTurnGames>
) {
  if (!chosen) return [];
  const actions = chosen.moves.map((move) => move.uci);
  const moves = rules
    .turnsForPosition(chosen.fen)
    ?.moves(chosen.fen, '', actions);
  return (
    moves &&
    historyPublicLog({ moves, actions, matched: false, position: chosen.fen })
  );
}
