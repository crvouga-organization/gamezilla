import { gameSessionPositionAt } from '@product/game-session-shared/game-session-position';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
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

function sameReplay(a: GameSession | null, b: GameSession | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.id === b.id &&
      a.fen === b.fen &&
      a.sides.length === b.sides.length &&
      a.sides.every((side, i) => side === b.sides[i]) &&
      a.moves.length === b.moves.length &&
      a.moves.every((move, i) => move.uci === b.moves[i]?.uci))
  );
}

function useReviewReplay(
  game: ReviewModel['current'],
  displayedPly: () => number,
  rules: ReturnType<typeof useTurnGames>
) {
  const replay = createMemo(() => game(), { equals: sameReplay });
  const fen = createMemo(() => {
    const chosen = replay();
    return chosen === null
      ? ''
      : (gameSessionPositionAt(chosen, displayedPly(), rules) ?? chosen.fen);
  });
  const moves = createMemo(() => recordedMoves(replay(), rules));
  return {
    fen,
    playedMoves: createMemo(() => playedThrough(moves() ?? [], displayedPly())),
  };
}

export function useGameSessionReview(model: ReviewModel) {
  const rules = useTurnGames();
  const [selection, setSelection] = createSignal('live');
  const [error, setError] = createSignal('');
  const game = useReviewedGame(model, selection);
  const [point, setPoint] = createSignal<ReviewPoint | null>((previous) =>
    retainedPoint(game(), previous)
  );
  const displayedPly = createMemo(
    () => point()?.ply ?? game()?.moves.length ?? 0
  );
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
  return {
    game,
    ...useReviewReplay(game, displayedPly, rules),
    reviewing,
    lastAction: createMemo(
      () => game()?.moves[displayedPly() - 1]?.uci ?? null
    ),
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
