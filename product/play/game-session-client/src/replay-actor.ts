import { actorEntry, openRemoteActor } from '@platform/actor-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import {
  GAME_SIDES,
  type GamePositionRules,
  type GameSide,
  isTurnRules,
  type RecordedMove,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  assertGameSessionPosition,
  gameSessionPositionAt,
} from '@product/game-session-shared/game-session-position';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';

export type ReplaySource = {
  readonly fen: string;
  readonly pgn: string;
  readonly actions: readonly string[];
};
type ReplayInput =
  | { kind: 'history'; gameId: string; games: readonly ReplaySource[] }
  | {
      kind: 'review';
      game: ReplaySource;
      sides: readonly GameSide[];
      ply?: number;
    };

export type ReplayMoves = readonly RecordedMove[] | null;
type ReplayOutput = readonly ReplayMoves[] | string;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function source(value: unknown): value is ReplaySource {
  return (
    record(value) &&
    typeof value['fen'] === 'string' &&
    typeof value['pgn'] === 'string' &&
    Array.isArray(value['actions']) &&
    value['actions'].every((action: unknown) => typeof action === 'string')
  );
}

function sides(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= GAME_SIDES.length &&
    value.every((side: unknown, i: number) => side === GAME_SIDES[i])
  );
}

function review(value: Record<string, unknown>) {
  const game = value['game'];
  if (!source(game) || game.pgn !== '' || !sides(value['sides'])) return false;
  const ply = value['ply'];
  return (
    ply === undefined ||
    (typeof ply === 'number' &&
      Number.isSafeInteger(ply) &&
      ply >= 0 &&
      ply <= game.actions.length)
  );
}

function input(value: unknown): value is ReplayInput {
  if (!record(value)) return false;
  if (value['kind'] === 'history') {
    const games = value['games'];
    return (
      typeof value['gameId'] === 'string' &&
      Array.isArray(games) &&
      games.every(source)
    );
  }
  return value['kind'] === 'review' && review(value);
}

function move(value: unknown): value is RecordedMove {
  return (
    record(value) &&
    typeof value['label'] === 'string' &&
    typeof value['before'] === 'string' &&
    typeof value['after'] === 'string' &&
    (!('action' in value) || typeof value['action'] === 'string') &&
    (!('side' in value) || GAME_SIDES.some((side) => side === value['side']))
  );
}

const contract = {
  name: 'game-replay',
  input,
  output: (value: unknown): value is ReplayOutput =>
    typeof value === 'string' ||
    (Array.isArray(value) &&
      value.every(
        (line: unknown) =>
          line === null || (Array.isArray(line) && line.every(move))
      )),
};

export function openReplayActor() {
  return openRemoteActor(contract);
}

function replayMoves(
  rules: GamePositionRules,
  game: ReplaySource
): ReplayMoves {
  if (!rules.recognizes(game.fen)) return null;
  return isTurnRules(rules)
    ? rules.moves(game.fen, game.pgn, game.actions)
    : [];
}

export function sessionSource(game: GameSession): ReplaySource {
  return { fen: game.fen, pgn: '', actions: game.moves.map(({ uci }) => uci) };
}

export function replayActorEntry(rules: TurnGames) {
  return actorEntry({
    ...contract,
    create() {
      return (request: ReplayInput, { signal }): ReplayOutput => {
        if (request.kind === 'history') {
          const selected = rules.byId(request.gameId);
          return request.games.map((game) => {
            signal.throwIfAborted();
            return replayMoves(selected, game);
          });
        }
        const { fen, actions } = request.game;
        const game = newGameSession({
          id: 'replay',
          creator: 'viewer',
          sides: request.sides,
          position: fen,
        });
        game.moves = actions.map((uci) => ({ uci, san: uci }));
        if (request.ply !== undefined) {
          const position = gameSessionPositionAt(game, request.ply, rules);
          if (position === null) throw new Error('Invalid replay selection');
          return position;
        }
        assertGameSessionPosition(game, rules);
        return [replayMoves(rules.forPosition(fen), request.game)];
      };
    },
  });
}

const BATCH_SIZE = 8;

type ReplayDelivery = {
  readonly done: (moves: readonly ReplayMoves[]) => void;
  readonly failed: (error: unknown) => void;
  readonly timers?: Timers | undefined;
  readonly now?: (() => number) | undefined;
};

function finishLocally(
  rules: GamePositionRules,
  games: readonly ReplaySource[],
  moves: ReplayMoves[],
  { timers, now, done, failed }: ReplayDelivery
) {
  function resume(): boolean {
    const start = now?.();
    const first = moves.length;
    try {
      for (let i = first; i < games.length; i++) {
        const game = games[i];
        if (!game) throw new Error('Missing replay source');
        moves.push(replayMoves(rules, game));
        if (!timers || moves.length === games.length) continue;
        const elapsed = start === undefined || !now ? 0 : now() - start;
        if (moves.length - first >= BATCH_SIZE || elapsed >= 2) return false;
      }
    } catch (error) {
      failed(error);
      return true;
    }
    done(moves);
    return true;
  }
  if (resume() || !timers) return;
  const timer = timers.setInterval(() => {
    if (resume()) timers.clearInterval(timer);
  }, 1);
  return () => timers.clearInterval(timer);
}

export function loadReplays(
  rules: GamePositionRules,
  games: readonly ReplaySource[],
  delivery: ReplayDelivery
) {
  const actor = games.length ? openReplayActor() : null;
  const moves: ReplayMoves[] = [];
  if (!actor) return finishLocally(rules, games, moves, delivery);
  const controller = new AbortController();
  const { signal } = controller;
  let stopLocal: (() => void) | undefined;
  const load = async () => {
    const count = Math.ceil(games.length / BATCH_SIZE);
    for (let page = 0; page < count; page++) {
      const start = page * BATCH_SIZE;
      const batch = games.slice(start, start + BATCH_SIZE);
      const result = await actor.ask(
        { kind: 'history', gameId: rules.id, games: batch },
        { signal }
      );
      signal.throwIfAborted();
      if (typeof result === 'string' || result.length !== batch.length)
        throw new Error('Expected one replay per game');
      moves.push(...result);
    }
  };
  void load()
    .then(
      () => {
        actor.stop();
        if (!signal.aborted) delivery.done(moves);
      },
      () => {
        actor.stop();
        if (!signal.aborted)
          stopLocal = finishLocally(rules, games, moves, delivery);
      }
    )
    .catch((error: unknown) => {
      if (!signal.aborted) delivery.failed(error);
    });
  return () => {
    controller.abort();
    actor.stop();
    stopLocal?.();
  };
}
