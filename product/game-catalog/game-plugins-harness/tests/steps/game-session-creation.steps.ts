import { expect } from 'bun:test';
import { switchSpaceGame } from '@product/game-session-harness/game-navigation';
import { createGameSessionIn } from '@product/game-session-harness/game-session-controls';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { gameSessionShownUnrated } from '@product/game-session-harness/game-session-reads';
import { initialHarnessPosition } from '@product/game-session-harness/simulation-fixtures';
import { Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { current, identityOf, toldOf } from './game-session-set-up-world';
import { anotherGame, before, gameOf, hostOf } from './game-world';

function spaceHostOf(w: HarnessWorld): string {
  return String(w.memo.get('spaceHost') ?? hostOf(w));
}

When('{actor} creates a game session', async (w, actor: string) => {
  const host = spaceHostOf(w);
  w.memo.set('game-session-host', host);
  await w.s.apply(createGameSessionIn, gameOf(w).shared.id, { host, actor });
});
When(
  '{actor} creates a game session against a bot',
  async (w, actor: string) => {
    const host = spaceHostOf(w);
    w.memo.set('game-session-host', host);
    await w.s.apply(createGameSessionIn, gameOf(w).shared.id, {
      host,
      actor,
      mode: 'vs-bot',
    });
  }
);

Then('{actor} is the creator of the game session', async (w, actor: string) => {
  expect((await current(w)).creator).toBe(await identityOf(w, actor));
});
Then('a new game session is being set up with no moves', async (w) => {
  const game = await current(w);
  expect(game.id).not.toBe(before(w).current?.id);
  expect(game.status).toBe('configuring');
  expect(game.moves).toEqual([]);
});
Then(
  "the game session is under way from the game's starting position",
  async (w) => {
    const game = await current(w);
    expect(game.status).toBe('active');
    expect(game.moves).toEqual([]);
    expect(game.fen).toBe(initialHarnessPosition(gameOf(w).shared, game.id));
  }
);
Then('the game session is unrated and untimed', async (w) => {
  const game = await current(w);
  expect({ minutes: game.minutes, increment: game.increment }).toEqual({
    minutes: 0,
    increment: 0,
  });
  expect(await w.s.read(gameSessionShownUnrated, hostOf(w))).toBe(true);
});

Then(
  '{actor} is told only the host creates a game session',
  async (w, actor: string) =>
    toldOf(w, actor, 'only the host creates a Game Session')
);
Then(
  '{actor} is told the game session must finish or be cancelled first',
  async (w, actor: string) => toldOf(w, actor, 'finish or cancel first')
);

When(
  '{actor} opens game sessions for a different game',
  async (w, actor: string) =>
    w.s.apply(switchSpaceGame, actor, anotherGame(w, 'vs-human').shared.id)
);
Then(
  'the game session {actor} was setting up is cancelled',
  async (w, actor: string) => {
    const original = before(w).current;
    if (!original) throw new Error('Missing original game session');
    expect(original.status).toBe('configuring');
    await w.s.apply(switchSpaceGame, actor, gameOf(w).shared.id);
    const seen = await w.s.until((s) => gameSessionView(s, actor), {
      pred: (shown) => shown.cancelled?.id === original.id,
    });
    expect(seen.cancelled?.id).toBe(original.id);
    expect(seen.current).toBeNull();
  }
);
