import { serialize } from 'bun:jsc';
import { expect, test } from 'bun:test';
import type { Projection, Work } from '@platform/room-client/room-actor';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  MATCH_GAME_KEY,
  MatchMoveApplied,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import {
  createMatchRoomModule,
  MatchMoveCompact,
} from '@product/game-session-shared/simulation-match-input';
import { gameRegistry } from '../src/game-registry';
import entry from '../src/match-room.actor';

const rules = createTurnGames(
  gameRegistry.flatMap((game) =>
    game.registration === undefined ? [] : [game.registration]
  )
);
const turnGameIds = rules.games.map((game) => game.rules.id);
const registry = JSON.stringify(turnGameIds);
const seat = { host: false, clientId: null };
const CHESS_START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const longHistoryGame = {
  id: 'game',
  white_id: 'alice',
  black_id: 'bob',
  revision: 1,
  fen: 'start',
  pgn: '1. e4 e5 '.repeat(1000),
  turn: 'alice',
  outcome: 'ongoing' as const,
  paused_at_ms: null,
  reason: null,
};

const chessStartGame: MatchRoomGame = {
  id: 'chess-game',
  white_id: 'alice',
  black_id: 'bob',
  revision: 1,
  fen: CHESS_START_FEN,
  pgn: '',
  turn: 'alice',
  outcome: 'ongoing',
  paused_at_ms: null,
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: 1_000,
};

function askActor(data: Work): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    entry({
      listen(receive) {
        receive({ kind: 'ask', id: 1, data: structuredClone(data) });
      },
      post(value) {
        if (
          typeof value === 'object' &&
          value &&
          'kind' in value &&
          value.kind !== 'ready'
        )
          resolve(structuredClone(value));
      },
      close: () => reject(new Error('unexpected actor stop')),
    });
  });
}

function committedWork(
  seed: Record<string, unknown>,
  event: Extract<
    Work['frame'],
    { kind: 'committed' }
  >['entries'][number]['event'],
  overrideRegistry: string = registry
): Work {
  return {
    identity: 'alice',
    seed,
    registry: overrideRegistry,
    seat,
    lastSeq: 1,
    synced: true,
    hasSyncedState: true,
    at: 1_000,
    queue: [],
    frame: { v: 1, kind: 'committed', entries: [{ seq: 2, event }] },
  };
}

function isProjection(value: unknown): value is Projection {
  return (
    typeof value === 'object' &&
    value !== null &&
    'committed' in value &&
    Array.isArray(value.committed)
  );
}

function resultData(reply: unknown): Projection {
  if (
    typeof reply !== 'object' ||
    reply === null ||
    !('kind' in reply) ||
    reply.kind !== 'result' ||
    !('data' in reply) ||
    !isProjection(reply.data)
  ) {
    throw new Error('expected actor result reply');
  }
  return reply.data;
}

function applyGameEdit(
  game: Record<string, unknown>,
  edit: Projection['committed'][number]
): Record<string, unknown> {
  const field = edit[0][1];
  if (edit[0].length !== 2 || edit[0][0] !== MATCH_GAME_KEY || !field) {
    throw new Error('unexpected committed edit path');
  }
  const next = { ...game };
  if (edit.length === 1) {
    Reflect.deleteProperty(next, field);
    return next;
  }
  if (edit.length === 2) {
    next[field] = edit[1];
    return next;
  }
  const [, suffix, prefix] = edit;
  const previous = next[field];
  if (
    typeof previous === 'string' &&
    typeof suffix === 'string' &&
    prefix === previous.length
  ) {
    next[field] = previous + suffix;
    return next;
  }
  throw new Error('unexpected prefix edit');
}

function patchedGame(
  base: Record<string, unknown>,
  edits: Projection['committed']
): Record<string, unknown> {
  let game = { ...base };
  for (const edit of edits) game = applyGameEdit(game, edit);
  return game;
}

test('the production match actor returns only the new move of a long history', async () => {
  const event = MatchMoveApplied({
    id: longHistoryGame.id,
    revision: 2,
    fen: 'after',
    pgnDelta: 'Nf3',
    turn: 'bob',
    outcome: 'ongoing',
    reason: null,
  });
  const reply = await askActor(
    committedWork({ [MATCH_GAME_KEY]: longHistoryGame }, event)
  );
  const result = resultData(reply);
  expect(result.committed).toContainEqual([
    [MATCH_GAME_KEY, 'pgn'],
    ' Nf3',
    longHistoryGame.pgn.length,
  ]);
  expect(serialize(result).byteLength).toBeLessThan(
    serialize(longHistoryGame).byteLength / 10
  );
});

const EXPECTED_E4_PGN = [
  '[Event "?"]',
  '[Site "?"]',
  '[Date "????.??.??"]',
  '[Round "?"]',
  '[White "?"]',
  '[Black "?"]',
  '[Result "*"]',
  '',
  '1. e4 *',
].join('\n');

test('the bundled match actor reduces a compact chess move identically to createMatchRoomModule(rules)', async () => {
  const event = MatchMoveCompact([2, 'e2e4', [299_000, 300_000, 1_000]]);
  const seed = { [MATCH_GAME_KEY]: chessStartGame };
  const expected = createMatchRoomModule(rules).reduce(seed, event)[
    MATCH_GAME_KEY
  ];
  const reply = await askActor(committedWork(seed, event));
  const result = resultData(reply);
  const actual = patchedGame(chessStartGame, result.committed);
  expect(actual).toEqual(expected);
  expect(actual).toMatchObject({
    revision: 2,
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    pgn: EXPECTED_E4_PGN,
    turn: 'bob',
    white_ms: 299_000,
    black_ms: 300_000,
    clock_at_ms: 1_000,
  });
});

test('the bundled match actor rejects a mismatched registry string', async () => {
  const event = MatchMoveCompact([2, 'e2e4', [299_000, 300_000, 1_000]]);
  const reply = await askActor(
    committedWork(
      { [MATCH_GAME_KEY]: chessStartGame },
      event,
      JSON.stringify(['wrong-game'])
    )
  );
  expect(reply).toEqual({
    kind: 'failure',
    id: 1,
    data: 'Invalid actor input',
  });
});
