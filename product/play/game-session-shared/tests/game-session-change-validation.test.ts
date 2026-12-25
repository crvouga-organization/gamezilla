import { expect, test } from 'bun:test';
import { GameSessionsChanged } from '@product/game-session-shared/game-session-commands';
import { gameSessionFeedProjector } from '@product/game-session-shared/game-session-feed';
import {
  GameSessionsAttr,
  newGameSession,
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
