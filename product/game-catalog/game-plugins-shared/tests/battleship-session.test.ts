import { expect, test } from 'bun:test';

import { battleshipGameShared } from '@product/battleship-shared/battleship-game';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import {
  resolveBattleshipShot,
  battleshipRules as rules,
} from '@product/battleship-shared/battleship-rules';
import { rematchGameSession } from '@product/game-session-shared/game-session-configuration';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import { playGameSessionMove } from '@product/game-session-shared/game-session-play';
import {
  assertGameSessionPosition,
  gameSessionPositionAt,
} from '@product/game-session-shared/game-session-position';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';

const fleets = {
  white:
    'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h',
  black:
    'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h',
};
const combo = encodeBattleshipPosition([], 'combo');
const catalog = createTurnGames([battleshipGameShared.registration]);
test('two seated players retain configured rules, turns and public replay across serialization and rematch', () => {
  let game = newGameSession({
    id: 'rounds',
    creator: 'alice',
    position: rules.initial(),
  });
  game.black = { kind: 'person', person: 'bob' };
  for (const choice of ['powers-on', 'streak']) {
    game = configuredGameSession(
      game,
      { operation: 'rules', choice, gameId: game.id, revision: game.revision },
      'alice',
      catalog
    ).game;
  }
  game.status = 'active';
  game.startedAt = 1;
  game.turnStartedAt = 1;
  const positions = [game.fen];
  expect(game.fen).toBe(combo);
  expect(gameSessionPositionAt(game, 0, catalog)).toBe(combo);
  for (const proposal of ['row/g2', 'j9', 'row/b1', 'i10', 'pulse/g6']) {
    const action = resolveBattleshipShot(game.fen, proposal, fleets);
    if (!action) throw new Error(proposal);
    const next = playGameSessionMove(game, action, 10, catalog);
    if (!next) throw new Error(action);
    game = next;
    positions.push(game.fen);
  }
  expect(game.turn).toBe('white');
  expect(JSON.stringify(game)).not.toContain('fleet:');
  expect(game.moves[0]?.uci).toBe('combo/row/g2:hit+f2:hit+h2:hit');
  const fresh = createTurnGames([
    { ...battleshipGameShared.registration, rules: { ...rules } },
  ]);
  const loaded = structuredClone(game);
  assertGameSessionPosition(loaded, fresh);
  for (const [ply, position] of positions.entries())
    expect(gameSessionPositionAt(loaded, ply, fresh)).toBe(position);
  expect(() =>
    assertGameSessionPosition({ ...loaded, moves: [] }, fresh)
  ).toThrow();
  const next = rematchGameSession(
    game,
    { id: 'next', creator: game.creator },
    ['alice', 'bob'],
    catalog
  );
  expect(next.fen).toBe(combo);
});

test('drops mode spawns random ? drops through session moves without leaking setups', () => {
  let game = newGameSession({
    id: 'drops-session',
    creator: 'alice',
    position: rules.initial(),
  });
  game.black = { kind: 'person', person: 'bob' };
  game = configuredGameSession(
    game,
    {
      operation: 'rules',
      choice: 'powers-drops',
      gameId: game.id,
      revision: game.revision,
    },
    'alice',
    catalog
  ).game;
  game.status = 'active';
  game.startedAt = 1;
  game.turnStartedAt = 1;
  const firstAction = resolveBattleshipShot(game.fen, 'a1', fleets, {
    review: 'reveal-on-victory',
    random: () => 0.25,
  });
  if (!firstAction) throw new Error('expected first drops action');
  const afterFirst = playGameSessionMove(game, firstAction, 10, catalog);
  if (!afterFirst) throw new Error('expected played drops move');
  expect(afterFirst.moves[0]?.uci).toContain('?');
  expect(JSON.stringify(afterFirst)).not.toContain('fleet:');
  assertGameSessionPosition(structuredClone(afterFirst), catalog);
});
