import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';
import { useSessionReplay } from './use-session-replay';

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

function validPly(value: number, count: number) {
  return Number.isInteger(value) && value >= 0 && value <= count;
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

export function useGameSessionReview(model: ReviewModel) {
  const rules = useTurnGames();
  const [selection, setSelection] = createSignal('live');
  const [error, setError] = createSignal('');
  const game = useReviewedGame(model, selection);
  const replay = createMemo(game, { equals: sameReplay });
  const turns = createMemo(() => {
    const chosen = replay();
    return chosen && rules.turnsForPosition(chosen.fen);
  });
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
      !validPly(value, chosen.moves.length) ||
      (value !== 0 && !turns())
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
  const board = useSessionReplay(replay, displayedPly, rules);
  return {
    game,
    ...board,
    currentMoves: createMemo(() =>
      game() === model.current() ? board.recordedMoves() : undefined
    ),
    reviewing,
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
