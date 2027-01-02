import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { GameSessionsChanged } from '@product/game-session-shared/game-session-commands';
import { gameSessionFeedProjector } from '@product/game-session-shared/game-session-feed';
import { playGameSessionMove } from '@product/game-session-shared/game-session-play';
import { gameSessionPositionAt } from '@product/game-session-shared/game-session-position';
import {
  compactGameSessionEvents,
  preservesSessionHistory,
  progressedGameSessions,
} from '@product/game-session-shared/game-session-progress';
import {
  GameSessionsAttr,
  gameSessionSchema,
  newGameSession,
  validateGameSessions,
} from '@product/game-session-shared/game-session-state';

test('applying a checkpoint reuses its validated history while fresh changes are validated again', () => {
  const current = newGameSession({
    id: 'next',
    creator: 'alice',
    position: 'start',
  });
  const history = [{ ...current, id: 'previous' }];
  let reads = 0;
  const games = {
    current,
    get history() {
      reads++;
      return history;
    },
  };
  const event = GameSessionsChanged({ games, commandId: 'first', reason: '' });
  const validated = reads;
  expect(validated).toBeGreaterThan(0);
  const applied = GameSessionsAttr.from(GameSessionsAttr(event.payload.games));
  gameSessionFeedProjector()({ seq: 1, event });
  expect(applied.history).toEqual(history);
  expect(applied.history).not.toBe(history);
  expect(reads).toBe(validated);
  history.push({ ...current, id: '' });
  expect(
    GameSessionsChanged.validatePayload({
      ...event.payload,
      commandId: 'second',
    })
  ).toBe(false);
  history[1] = { ...current, id: 'rematch' };
  const next = GameSessionsChanged({ games, commandId: 'third', reason: '' });
  expect(GameSessionsAttr.parse(next.payload.games).history).toHaveLength(2);
  expect(applied.history).toHaveLength(1);
});

describe('a space with a long shared history', () => {
  const game = (id: string) => ({
    ...newGameSession({ id, creator: 'alice', position: 'start' }),
    moves: [{ uci: 'e2e4', san: 'e4' }],
  });
  const games = GameSessionsAttr.parse({
    current: game('now'),
    history: [game('first'), game('second')],
  });
  const current = present(games.current, 'the current game');
  const withMove = (move: object) => ({
    ...games,
    current: { ...current, moves: [...current.moves, move] },
  });

  // regression: every-move-rechecks-shared-history
  test('checks only what is new when somebody moves or starts the next game', () => {
    const moved = GameSessionsAttr.parse(withMove({ uci: 'e7e5', san: 'e5' }));
    expect(moved.history[0]).toBe(games.history[0]);
    expect(moved.history[1]).toBe(games.history[1]);
    const played = present(moved.current, 'the moved game');
    const next = GameSessionsAttr.parse({
      current: game('next'),
      history: [...moved.history, played],
    });
    expect(next.history[0]).toBe(games.history[0]);
    expect(next.history[2]).toBe(played);
  });

  test('still refuses a broken game beside games it has checked', () => {
    const [first] = games.history;
    expect(validateGameSessions({ ...games, history: [first] })).toBe(true);
    for (const broken of [{ ...first, id: '' }, { ...first, extra: 1 }, null])
      expect(validateGameSessions({ ...games, history: [first, broken] })).toBe(
        false
      );
    expect(() =>
      GameSessionsAttr.parse({ ...games, history: [{ ...first, turn: 'red' }] })
    ).toThrow();
  });

  test('takes a move with a code and a name, and nothing else', () => {
    const uci = 'x'.repeat(256);
    expect(validateGameSessions(withMove({ uci, san: 'x' }))).toBe(true);
    for (const move of [
      { uci: `${uci}x`, san: 'x' },
      { uci: '', san: 'x' },
      { uci: 'e7e5', san: '' },
      { uci: 'e7e5' },
      { uci: 5, san: 'e5' },
      { uci: 'e7e5', san: 'e5', fen: 'start' },
      ['e7e5', 'e5'],
    ])
      expect(validateGameSessions(withMove(move))).toBe(false);
  });
});

test('a change that cannot replay as progress keeps its full session', () => {
  const setup = newGameSession({
    id: 'first',
    creator: 'alice',
    position: 'start',
  });
  const active = { ...setup, status: 'active' as const };
  const moves = [{ uci: 'step', san: 'step' }];
  for (const [before, after] of [
    [setup, { ...active, moves }],
    [active, { ...active, fen: '@rules/counter/v2:2', moves }],
  ] as const) {
    const state = GameSessionsAttr({ current: before, history: [] });
    const event = GameSessionsChanged({
      games: { current: after, history: [] },
      commandId: 'move',
      reason: '',
    });
    expect(compactGameSessionEvents(state, [event])).toEqual([event]);
  }
});

test('replay cannot replace completed history, restore an earlier result or change editions mid-game', () => {
  const base = newGameSession({
    id: 'earlier',
    creator: 'alice',
    position: 'counter:1',
  });
  const earlier = {
    ...base,
    status: 'completed' as const,
    endedAt: 123,
    outcome: 'draw',
  };
  const current = { ...base, id: 'playing', status: 'active' as const };
  const games = { current, history: [earlier] };
  const switched = { ...current, fen: '@rules/counter/v2:2' };
  expect(preservesSessionHistory(games, { current, history: [] })).toBe(false);
  expect(
    preservesSessionHistory(games, {
      current,
      history: [{ ...earlier, outcome: 'white wins' }],
    })
  ).toBe(false);
  expect(preservesSessionHistory(games, { ...games, current: switched })).toBe(
    false
  );
  expect(
    preservesSessionHistory({ current: earlier, history: [] }, games)
  ).toBe(true);
  expect(
    progressedGameSessions(games, {
      game: switched,
      base: 0,
      moves: [{ uci: 'step', san: 'step' }],
      commandId: 'id',
      reason: '',
    })
  ).toBe(games);
});

test('a completed game reloaded through JSON still moves to history after a restart', () => {
  // In-memory games carry undoApprovals: undefined; JSON drops the key.
  // The reloaded form must still count as the same game, or devices
  // reject the rematch GameSessionsChanged and keep the finished game.
  const earlier = {
    ...newGameSession({ id: 'earlier', creator: 'alice', position: 'start' }),
    status: 'completed' as const,
    endedAt: 123,
    outcome: 'draw',
    undoApprovals: undefined,
  };
  const reloaded = gameSessionSchema.parse(
    JSON.parse(JSON.stringify(earlier))
  ) as typeof earlier;
  expect(Object.hasOwn(reloaded, 'undoApprovals')).toBe(false);
  const current = newGameSession({
    id: 'rematch',
    creator: 'alice',
    position: 'start',
  });
  expect(
    preservesSessionHistory(
      { current: earlier, history: [] },
      { current, history: [reloaded] }
    )
  ).toBe(true);
  expect(
    preservesSessionHistory(
      { current: earlier, history: [] },
      { current, history: [{ ...reloaded, outcome: 'white wins' }] }
    )
  ).toBe(false);
});

function playableEdition(edition?: string): GameRules {
  const prefix = edition ? '@rules/count/' + edition + ':' : 'count:';
  const position = (ply: number) => prefix + String(ply * (edition ? 2 : 1));
  return {
    id: 'count',
    ...(edition ? { edition } : {}),
    initial: () => position(0),
    recognizes: (fen) => fen.startsWith(prefix),
    play: (_fen, action, _history, actions) => ({
      position: action === 'escape' ? 'count:99' : position(actions.length + 1),
      label: 'step',
      history: '',
      turn: actions.length % 2 === 0 ? 'black' : 'white',
      winner: null,
      reason: null,
    }),
    legal: () => ['step'],
    moves: () => [],
    canWin: () => true,
    replay: (_actions, ply) => position(ply),
  };
}

test('serialized space play and replay stay on their original edition across A to B to A to B', () => {
  const a = playableEdition();
  const b = playableEdition('second');
  for (const original of [a, b]) {
    let game = newGameSession({
      id: 'match',
      creator: 'alice',
      position: original.initial(),
    });
    game.status = 'active';
    for (const current of [a, b, a, b]) {
      const catalogue = createTurnGames([
        {
          rules: current,
          retainedRules: [current === a ? b : a],
          capabilities: {},
        },
      ]);
      const restored = gameSessionSchema.parse(
        JSON.parse(JSON.stringify(game))
      );
      game = present(
        playGameSessionMove(restored, 'step', 0, catalogue),
        'legal move'
      );
      expect(gameSessionPositionAt(game, 0, catalogue)).toBe(
        original.initial()
      );
      expect(gameSessionPositionAt(game, game.moves.length, catalogue)).toBe(
        game.fen
      );
      if (original === b)
        expect(playGameSessionMove(game, 'escape', 0, catalogue)).toBeNull();
    }
    expect(game.fen).toBe(original === a ? 'count:4' : '@rules/count/second:8');
  }
});
