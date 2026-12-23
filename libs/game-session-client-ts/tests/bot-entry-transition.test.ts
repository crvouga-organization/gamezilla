import { expect, test } from 'bun:test';
import { useGameSessionChoices } from '@libs/game-session-client-ts/use-game-session-choices';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { createMemo, createRoot, flush } from 'solid-js';

function botEntry() {
  const game = newGameSession({
    id: 'local',
    creator: 'alice',
    position: 'initial',
    mode: 'vs-bot',
  });
  let current: GameSession | null = null;
  const pending = Promise.withResolvers<string | null>();
  const operations: string[] = [];
  const draft = createMemo(() => '');
  const { choices, dispose } = createRoot((close) => ({
    dispose: close,
    choices: useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'practice',
      current: () => current,
      latest: () => current,
      privateSetup: {
        has: () => false,
        draft,
        complete: () => true,
      },
      send: (choice) =>
        new Promise((resolve) => {
          operations.push(choice.operation);
          if (choice.operation === 'create') {
            current = game;
            resolve(pending.promise);
            return;
          }
          resolve(game.id);
        }),
    }),
  }));
  return { game, pending, operations, dispose, choices };
}

test('one press owns the whole automatic setup until the session starts', async () => {
  const { choices, pending, game, operations, dispose } = botEntry();
  try {
    const start = choices.startBots();
    flush();
    expect(choices.startingFromEntry()).toBe(true);
    expect(choices.startBots()).toBe(start);
    pending.resolve(game.id);
    await start;
    expect(operations).toEqual(['create', 'ready', 'start']);
    flush();
    expect(choices.startingFromEntry()).toBe(false);
  } finally {
    dispose();
  }
});

test('a refusal releases automatic setup and lets the host resume manually', async () => {
  const { choices, pending, operations, dispose } = botEntry();
  try {
    const start = choices.startBots();
    pending.reject(new Error('Room unavailable'));
    await expect(start).rejects.toThrow('Room unavailable');
    flush();
    expect(choices.startingFromEntry()).toBe(false);
    expect(operations).toEqual(['create']);
    const resume = choices.startBots();
    flush();
    expect(choices.startingFromEntry()).toBe(false);
    await resume;
    expect(operations).toEqual(['create', 'ready', 'start']);
  } finally {
    dispose();
  }
});

test('leaving during automatic setup never readies or starts a stale session', async () => {
  const { choices, pending, game, operations, dispose } = botEntry();
  const start = choices.startBots();
  dispose();
  pending.resolve(game.id);
  await start;
  expect(operations).toEqual(['create']);
});
