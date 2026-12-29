import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { GameSessionsChanged } from '@product/game-session-shared/game-session-commands';
import { gameSessionFeedProjector } from '@product/game-session-shared/game-session-feed';
import {
  GameSessionsAttr,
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
