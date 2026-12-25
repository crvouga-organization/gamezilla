import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import type {
  GamePositionRules,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { decodeTurnTimes } from '@product/game-matchmaking-shared/multiplayer-clock';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { createEffect, createMemo, createSignal, untrack } from 'solid-js';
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
  const pending: T[] = [];
  for (const game of games) {
    if (!('moves' in game) && game.outcome === 'ongoing') continue;
    const old = previous.get(game.id);
    if (old && unchanged(game, old)) {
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
      pending.push(game);
    }
  }
  function finish(lines: readonly ReplayMoves[]) {
    const available = new Map(cached);
    for (const [index, game] of pending.entries()) {
      const moves = lines[index];
      if (!moves) continue;
      available.set(game.id, {
        game,
        moves,
        actions: missing[index]?.actions ?? [],
        turnTimes: replayTimes(previous.get(game.id), game, moves.length),
      });
    }
    const replays = new Map<string, HistoryReplay<T>>();
    for (const game of games) {
      const replay = available.get(game.id);
      if (replay) replays.set(game.id, replay);
    }
    return replays;
  }
  return { missing, cached, finish };
}

export function useHistoryReplays<T extends Game>(
  games: () => readonly T[],
  selected: () => GamePositionRules
) {
  const timers = useOptionalTimers();
  const now = useOptionalFramePort()?.monotonicNow;
  const source = createMemo(() => ({ games: games(), rules: selected() }));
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
  createEffect(source, (current) => {
    const { games, rules } = current;
    setFailure(undefined);
    const previous = untrack(page);
    const { missing, cached, finish } = prepare(
      games,
      previous?.source.rules === rules ? previous.replays : new Map()
    );
    setPage({ source: current, replays: cached, loading: !!missing.length });
    if (!missing.length) return;
    return loadReplays(rules, missing, {
      timers,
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
    replays: createMemo(
      () => current()?.replays ?? new Map<string, HistoryReplay<T>>()
    ),
    loading: () => current()?.loading ?? true,
  };
}
