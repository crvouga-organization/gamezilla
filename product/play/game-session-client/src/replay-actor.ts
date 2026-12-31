import { actorEntry, openRemoteActor } from '@platform/actor-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import {
  findPositionRules,
  isTurnRules,
  positionEdition,
  recognizesEdition,
} from '@platform/turn-game-shared/game-capabilities';
import {
  GAME_SIDES,
  type GamePositionRules,
  type GameSide,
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
import {
  type ContinuationPage,
  type ContinuationRequest,
  searchContinuations,
} from './history-continuations';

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

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function index(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function plies(
  value: unknown,
  limit = Number.MAX_SAFE_INTEGER
): value is number[] {
  if (!Array.isArray(value)) return false;
  let previous = -1;
  for (const ply of value) {
    if (!index(ply) || ply <= previous || ply > limit) return false;
    previous = ply;
  }
  return true;
}

function searchLine(value: unknown, start: number | null) {
  if (!record(value) || !strings(value['notation'])) return false;
  const outcome = value['outcome'];
  if (outcome !== 'won' && outcome !== 'lost' && outcome !== 'draw')
    return false;
  if ('visits' in value)
    return plies(value['visits'], value['notation'].length);
  const count = start === null ? value['notation'].length + 1 : 1;
  return (
    typeof value['gameId'] === 'string' &&
    strings(value['positions']) &&
    value['positions'].length === count
  );
}

function continuationRequest(value: unknown): value is ContinuationRequest {
  if (!record(value) || value['kind'] !== 'continuations') return false;
  const start = value['start'];
  return (
    (start === null || index(start)) &&
    (value['key'] === null || typeof value['key'] === 'string') &&
    strings(value['suffix']) &&
    Array.isArray(value['games']) &&
    value['games'].every((game: unknown) => searchLine(game, start))
  );
}

function choice(value: unknown) {
  return (
    record(value) &&
    typeof value['label'] === 'string' &&
    index(value['won']) &&
    index(value['lost']) &&
    index(value['draw']) &&
    value['count'] === value['won'] + value['lost'] + value['draw']
  );
}

function match(value: unknown) {
  return (
    record(value) &&
    plies(value['visits']) &&
    (value['first'] === null || index(value['first']))
  );
}

function continuationPage(value: unknown): value is ContinuationPage {
  return (
    record(value) &&
    Array.isArray(value['matches']) &&
    value['matches'].every(match) &&
    Array.isArray(value['choices']) &&
    value['choices'].every(choice)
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

export function openContinuationActor() {
  return openRemoteActor({
    name: contract.name,
    input: continuationRequest,
    output: continuationPage,
  });
}

function replayMoves(
  rules: GamePositionRules,
  game: ReplaySource,
  catalogue?: TurnGames
): ReplayMoves {
  try {
    const selected = catalogue ? findPositionRules(catalogue, game.fen) : rules;
    if (selected?.id !== rules.id || !recognizesEdition(selected, game.fen))
      return null;
    if (!isTurnRules(selected)) return [];
    const moves = selected.moves(game.fen, game.pgn, game.actions);
    const edition = positionEdition(game.fen);
    return moves.every(
      (move) =>
        positionEdition(move.before) === edition &&
        positionEdition(move.after) === edition
    )
      ? moves
      : null;
  } catch {
    return null;
  }
}

export function sessionSource(game: GameSession): ReplaySource {
  return { fen: game.fen, pgn: '', actions: game.moves.map(({ uci }) => uci) };
}

export function replayActorEntry(rules: TurnGames) {
  return actorEntry({
    name: contract.name,
    input: (value: unknown): value is ReplayInput | ContinuationRequest =>
      input(value) || continuationRequest(value),
    output: (value: unknown): value is ReplayOutput | ContinuationPage =>
      contract.output(value) || continuationPage(value),
    create() {
      return (request, { signal }) => {
        if (request.kind === 'continuations')
          return searchContinuations(rules, request, signal);
        if (request.kind === 'history') {
          const selected = rules.byId(request.gameId);
          return request.games.map((game) => {
            signal.throwIfAborted();
            return replayMoves(selected, game, rules);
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
  readonly catalogue?: TurnGames | undefined;
  readonly done: (moves: readonly ReplayMoves[]) => void;
  readonly failed: (error: unknown) => void;
  readonly timers?: Timers | undefined;
  readonly now?: (() => number) | undefined;
};

function finishLocally(
  rules: GamePositionRules,
  games: readonly ReplaySource[],
  moves: ReplayMoves[],
  { timers, now, done, failed, catalogue }: ReplayDelivery
) {
  function resume(): boolean {
    const start = now?.();
    const first = moves.length;
    try {
      for (let i = first; i < games.length; i++) {
        const game = games[i];
        if (!game) throw new Error('Missing replay source');
        moves.push(replayMoves(rules, game, catalogue));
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
