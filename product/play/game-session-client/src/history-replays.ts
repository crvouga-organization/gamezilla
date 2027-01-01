import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import type {
  GamePositionRules,
  RecordedMove,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { decodeTurnTimes } from '@product/game-matchmaking-shared/multiplayer-clock';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { createMemo, createSignal, untrack } from 'solid-js';
import { sameGameSnapshot } from './history-identity';
import {
  loadReplays,
  type ReplayMoves,
  type ReplaySource,
  sessionSource,
} from './replay-actor';

type StoredGame = Pick<
  MultiplayerGame,
  'id' | 'fen' | 'pgn' | 'revision' | 'turn_times' | 'outcome'
>;

type Game = StoredGame | GameSession;

export function finishedTurnTimes(
  game: Pick<StoredGame, 'revision' | 'turn_times'>,
  moveCount: number
) {
  return moveCount <= game.revision
    ? decodeTurnTimes(game.turn_times, moveCount)
    : undefined;
}

export type HistoryReplay<T extends Game> = {
  game: T;
  actions: readonly string[];
  moves: readonly RecordedMove[];
  turnTimes: ReturnType<typeof finishedTurnTimes>;
};

function replayTimes(
  old: HistoryReplay<Game> | undefined,
  game: Game,
  moveCount: number
) {
  if (!('turn_times' in game)) return undefined;
  if (
    old &&
    'turn_times' in old.game &&
    old.moves.length === moveCount &&
    old.game.revision === game.revision &&
    old.game.turn_times === game.turn_times
  )
    return old.turnTimes;
  return finishedTurnTimes(game, moveCount);
}

function unchanged(game: Game, previous: HistoryReplay<Game>) {
  if (game.fen !== previous.game.fen) return false;
  if (!('moves' in game))
    return !('moves' in previous.game) && game.pgn === previous.game.pgn;
  return (
    'moves' in previous.game &&
    (game.moves === previous.game.moves ||
      (game.moves.length === previous.actions.length &&
        game.moves.every(({ uci }, index) => uci === previous.actions[index])))
  );
}

function prepare<T extends Game>(
  games: readonly T[],
  previous: ReadonlyMap<string, HistoryReplay<T>>
) {
  const missing: ReplaySource[] = [];
  const cached = new Map<string, HistoryReplay<T>>();
  const pending: { game: T; old: HistoryReplay<T> | undefined }[] = [];
  for (const game of games) {
    if (!('moves' in game) && game.outcome === 'ongoing') continue;
    const old = previous.get(game.id);
    if (old && sameGameSnapshot(old.game, game)) {
      cached.set(game.id, old);
    } else if (old && unchanged(game, old)) {
      cached.set(game.id, {
        ...old,
        game,
        turnTimes: replayTimes(old, game, old.moves.length),
      });
    } else {
      missing.push(
        'moves' in game
          ? sessionSource(game)
          : { fen: game.fen, pgn: game.pgn, actions: [] }
      );
      pending.push({ game, old });
    }
  }
  function finish(lines: readonly ReplayMoves[]) {
    const replays = new Map<string, HistoryReplay<T>>();
    let index = 0;
    for (const game of games) {
      const request = pending[index];
      if (game !== request?.game) {
        const replay = cached.get(game.id);
        if (replay) replays.set(game.id, replay);
        continue;
      }
      const moves = lines[index];
      const actions = missing[index]?.actions ?? [];
      index++;
      if (moves) {
        replays.set(game.id, {
          game,
          moves,
          actions,
          turnTimes: replayTimes(request.old, game, moves.length),
        });
      }
    }
    return replays;
  }
  return { missing, cached, finish };
}

export function useHistoryReplays<T extends Game>(
  games: () => readonly T[],
  selected: () => GamePositionRules,
  catalogue?: () => TurnGames
) {
  const timers = useOptionalTimers();
  const now = useOptionalFramePort()?.monotonicNow;
  const source = createSteadyMemo(() => ({
    games: games(),
    rules: selected(),
    catalogue: catalogue?.(),
  }));
  type Page = {
    source: ReturnType<typeof source>;
    replays: ReadonlyMap<string, HistoryReplay<T>>;
    loading: boolean;
  };
  const [page, setPage] = createSignal<Page>();
  const [failure, setFailure] = createSignal<{
    source: ReturnType<typeof source>;
    error: unknown;
  }>();
  const batch = createMemo(() => {
    const current = source();
    const previous = untrack(page);
    const retained =
      previous?.source.rules === current.rules &&
      previous.source.catalogue === current.catalogue
        ? previous.replays
        : new Map<string, HistoryReplay<T>>();
    return { current, ...prepare(current.games, retained) };
  });
  createSteadyEffect(batch, ({ current, missing, cached, finish }) => {
    setFailure(undefined);
    setPage({ source: current, replays: cached, loading: !!missing.length });
    if (!missing.length) return;
    return loadReplays(current.rules, missing, {
      timers,
      catalogue: current.catalogue,
      now,
      done: (lines) =>
        setPage({ source: current, replays: finish(lines), loading: false }),
      failed: (error) => setFailure({ source: current, error }),
    });
  });
  const current = createMemo(() => {
    const failed = failure();
    if (failed?.source === source()) throw failed.error;
    const loaded = page();
    return loaded?.source === source() ? loaded : undefined;
  });
  return {
    replays: createMemo(() => current()?.replays ?? batch().cached),
    loading: () => current()?.loading ?? true,
  };
}
