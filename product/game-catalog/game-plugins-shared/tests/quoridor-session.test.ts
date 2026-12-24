import { expect, test } from 'bun:test';

import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  playGameSessionChoice,
  playGameSessionMove,
} from '@product/game-session-shared/game-session-play';
import {
  assertGameSessionPosition,
  gameSessionLegalMoves,
  gameSessionPositionAt,
} from '@product/game-session-shared/game-session-position';
import {
  type GameSession,
  LOCAL_GAME_SESSION_SIDE,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { takeBack } from '@product/game-session-shared/game-session-takeback';
import {
  quoridorFourGameShared,
  quoridorGameShared,
  quoridorHillGameShared,
} from '@product/quoridor-shared/quoridor-game';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';

type SharedGame = typeof quoridorGameShared;

const HOST = 'alice';
const PICKS = [0, 5, 2, 9, 1];

function restartedServer(shared: SharedGame) {
  const { registration } = shared;
  return createTurnGames([
    { ...registration, rules: { ...registration.rules } },
  ]);
}

function sharedTable(shared: SharedGame, choices: readonly string[]) {
  const { rules } = shared.registration;
  const catalog = restartedServer(shared);
  let game = newGameSession({
    id: 'customised',
    creator: HOST,
    position: rules.initial(),
    sides: gameSides(rules),
  });
  for (const side of game.sides.slice(1)) game[side] = LOCAL_GAME_SESSION_SIDE;
  for (const choice of choices)
    game = configuredGameSession(
      game,
      { operation: 'rules', choice, gameId: game.id, revision: game.revision },
      HOST,
      catalog
    ).game;
  const started = playGameSessionChoice(
    { ...game, ready: ['white'] },
    { operation: 'start', gameId: game.id, revision: game.revision },
    { actor: HOST, now: 1 },
    catalog
  );
  if (started === null) throw new Error('the table did not start');
  return started;
}

function played(shared: SharedGame, start: GameSession): GameSession[] {
  const catalog = restartedServer(shared);
  const boards = [start];
  for (const pick of PICKS) {
    const game = boards.at(-1) ?? start;
    const legal = gameSessionLegalMoves(game, catalog);
    const next = playGameSessionMove(game, legal[pick] ?? '', 2, catalog);
    if (next === null) throw new Error(`${String(legal[pick])} was refused`);
    boards.push(next);
  }
  return boards;
}

const TABLES = [
  ['two players', quoridorGameShared],
  ['four players', quoridorFourGameShared],
  ['king of the hill', quoridorHillGameShared],
] as const;
const OPTIONS = [
  ['a smaller board', ['size:7']],
  ['fewer walls', ['walls:3']],
  ['a smaller board and fewer walls', ['size:5', 'walls:2']],
] as const;

test.each(
  TABLES.flatMap(([mode, shared]) =>
    OPTIONS.map(([option, choices]) => ({ mode, shared, option, choices }))
  )
)(
  '$mode on $option: the game continues, reviews and takes back moves after the server restarts',
  ({ shared, choices }) => {
    const boards = played(shared, sharedTable(shared, choices));
    const last = boards.at(-1);
    if (last === undefined) throw new Error('nothing was played');
    const stored = structuredClone(last);
    assertGameSessionPosition(stored, restartedServer(shared));
    const catalog = restartedServer(shared);
    for (const [ply, board] of boards.entries())
      expect(gameSessionPositionAt(stored, ply, catalog)).toBe(board.fen);
    const next = gameSessionLegalMoves(stored, catalog)[0] ?? '';
    expect(
      playGameSessionMove(stored, next, 3, restartedServer(shared))?.moves
    ).toHaveLength(boards.length);
    expect(takeBack(stored, HOST, 4, restartedServer(shared))?.fen).toBe(
      boards.at(-2)?.fen
    );
  }
);

test('a stored customised game whose moves were cut is still refused', () => {
  const boards = played(
    quoridorGameShared,
    sharedTable(quoridorGameShared, ['size:7'])
  );
  const last = structuredClone(boards.at(-1));
  if (last === undefined) throw new Error('nothing was played');
  expect(() =>
    assertGameSessionPosition(
      { ...last, moves: last.moves.slice(0, -1) },
      restartedServer(quoridorGameShared)
    )
  ).toThrow('does not match its action history');
});
