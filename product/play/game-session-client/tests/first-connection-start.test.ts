import { expect, test } from 'bun:test';
import { confirmGameSessionChoice } from '@product/game-session-client/confirm-game-session-choice';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { localFailure } from './reference-local-failure';

const INVITE = {
  operation: 'invite',
  side: 'black',
  person: 'bob',
  gameId: 'race-1',
  revision: 0,
} as const;

async function inviteOffline(
  arriving: boolean,
  choice: GameSessionChoice = INVITE
) {
  const { room, timers, clock, rules } = await localFailure();
  const pending = new Set<() => void>();
  let answer = 'none';
  const answered = confirmGameSessionChoice(
    {
      room,
      timers,
      clock,
      rules,
      pending,
      actor: 'alice',
      mayRunLocally: () => false,
      arriving: () => arriving,
    },
    choice
  ).then(
    () => {
      answer = 'accepted';
    },
    (cause: unknown) => {
      answer = cause instanceof Error ? cause.message : 'failed';
    }
  );
  await Promise.resolve();
  return { room, clock, pending, answered, answer: () => answer };
}

test.each(['accept', 'decline'] as const)(
  '%s cannot queue an answer to a cached invitation before the room syncs',
  async (operation) => {
    const invite = await inviteOffline(true, {
      operation,
      side: 'black',
      gameId: INVITE.gameId,
      revision: 2,
    });
    try {
      expect(invite.pending.size).toBe(0);
      await invite.answered;
      expect(invite.answer()).toBe('connection needed');
    } finally {
      invite.room.close();
    }
  }
);

test('without a connection on its way a choice for the shared game is refused at once', async () => {
  const invite = await inviteOffline(false);
  await invite.answered;
  expect(invite.answer()).toBe('connection needed');
  expect(invite.pending.size).toBe(0);
  invite.room.close();
});

test('a choice made while the first connection is being set up waits for it, and says so when none comes', async () => {
  const invite = await inviteOffline(true);
  invite.clock.advance(14_999);
  await Promise.resolve();
  expect(invite.answer()).toBe('none');
  invite.clock.advance(1);
  await invite.answered;
  expect(invite.answer()).toBe('connection needed');
  expect(invite.pending.size).toBe(0);
  invite.room.close();
});

test('leaving the game while it waits for the first connection ends the wait', async () => {
  const invite = await inviteOffline(true);
  expect(invite.pending.size).toBe(1);
  for (const leave of invite.pending) leave();
  await invite.answered;
  expect(invite.answer()).toBe('connection needed');
  expect(invite.pending.size).toBe(0);
  invite.room.close();
});
